import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../src/index.js';
import { User, Department, Category, Complaint, Notification, ComplaintHistory } from '../src/models.js';
import bcrypt from 'bcryptjs';

process.env.JWT_SECRET = 'test-only-signing-secret-at-least-32-chars';
let mongo;
let server;
let base;
let ids;
const password = 'Demo-Password-2026';

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({})));
  const it = await Department.create({ name: 'IT Services' });
  const facilities = await Department.create({ name: 'Facilities' });
  const hash = await bcrypt.hash(password, 4);
  const [employee, otherEmployee, staff, manager, otherManager, admin] = await User.create([
    { name: 'Employee One', email: 'employee@example.test', passwordHash: hash, role: 'Employee' },
    { name: 'Employee Two', email: 'other@example.test', passwordHash: hash, role: 'Employee' },
    { name: 'Staff One', email: 'staff@example.test', passwordHash: hash, role: 'Staff', department: it._id },
    { name: 'Manager One', email: 'manager@example.test', passwordHash: hash, role: 'Department Manager', department: it._id },
    { name: 'Manager Two', email: 'manager2@example.test', passwordHash: hash, role: 'Department Manager', department: facilities._id },
    { name: 'Admin', email: 'admin@example.test', passwordHash: hash, role: 'Super Admin' },
  ]);
  it.manager = manager._id; await it.save();
  const category = await Category.create({ name: 'Network & Internet', department: it._id });
  const otherCategory = await Category.create({ name: 'Building Maintenance', department: facilities._id });
  ids = { employee, otherEmployee, staff, manager, otherManager, admin, it, facilities, category, otherCategory };
});

async function login(email) {
  const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(res.status, 200);
  return (await res.json()).token;
}
async function request(url, token, method = 'GET', body) {
  const res = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}

test('complaint follows submit, assignment, investigation, automatic close, and reopen workflow', async () => {
  const employeeToken = await login('employee@example.test');
  const managerToken = await login('manager@example.test');
  const staffToken = await login('staff@example.test');
  const submitted = await request('/complaints', employeeToken, 'POST', { title: 'Library Wi-Fi issue', description: 'Connection drops every few minutes.', category: ids.category.id, priority: 'High' });
  assert.equal(submitted.status, 201);
  assert.equal(submitted.data.status, 'Open');
  assert.equal(String(submitted.data.department._id), String(ids.it._id));
  assert.match(submitted.data.complaintNumber, /^CMP-\d{4}-[A-F0-9]{6}$/);

  const id = submitted.data._id;
  assert.equal((await request(`/complaints/${id}`, managerToken, 'PATCH', { assignee: ids.staff.id })).status, 200);
  assert.equal((await request(`/complaints/${id}`, staffToken, 'PATCH', { status: 'In Progress' })).status, 200);
  assert.equal((await request(`/complaints/${id}`, staffToken, 'PATCH', { status: 'Resolved' })).status, 400);
  const closed = await request(`/complaints/${id}`, staffToken, 'PATCH', { status: 'Resolved', resolutionDetails: 'Replaced the access point.' });
  assert.equal(closed.status, 200);
  assert.equal(closed.data.status, 'Closed');
  assert.equal(closed.data.resolutionDetails, 'Replaced the access point.');
  assert.equal((await request(`/complaints/${id}`, employeeToken, 'PATCH', { status: 'Reopened' })).data.status, 'Reopened');

  const managerQueue = await request('/complaints?status=Reopened', managerToken);
  assert.equal(managerQueue.data.length, 1);
  assert.equal(managerQueue.data[0].assignee, null);
  assert.ok(await ComplaintHistory.countDocuments({ complaint: id }) >= 5);
  assert.ok(await Notification.countDocuments({ complaint: id }) >= 2);
});

test('complaint lists and individual records enforce employee and department boundaries', async () => {
  const employeeToken = await login('employee@example.test');
  const otherEmployeeToken = await login('other@example.test');
  const managerToken = await login('manager@example.test');
  const otherManagerToken = await login('manager2@example.test');
  const item = await Complaint.create({ title: 'Test issue title', description: 'A sufficiently detailed test issue.', category: ids.category._id, department: ids.it._id, employee: ids.employee._id });
  assert.equal((await request(`/complaints/${item.id}`, otherEmployeeToken)).status, 403);
  assert.equal((await request('/complaints', employeeToken)).data.length, 1);
  assert.equal((await request('/complaints', otherEmployeeToken)).data.length, 0);
  assert.equal((await request(`/complaints/${item.id}`, otherManagerToken)).status, 403);
  assert.equal((await request(`/complaints/${item.id}`, managerToken)).status, 200);
});

test('staff cannot change unassigned complaints and unauthenticated calls are rejected', async () => {
  const staffToken = await login('staff@example.test');
  const otherStaff = await User.create({ name: 'Staff Two', email: 'staff2@example.test', passwordHash: await bcrypt.hash(password, 4), role: 'Staff', department: ids.it._id });
  const item = await Complaint.create({ title: 'Test issue title', description: 'A sufficiently detailed test issue.', category: ids.category._id, department: ids.it._id, employee: ids.employee._id, assignee: otherStaff._id });
  assert.equal((await request(`/complaints/${item.id}`, staffToken, 'PATCH', { status: 'In Progress' })).status, 403);
  assert.equal((await request('/complaints')).status, 401);
});

test('employee may edit an open complaint and cannot edit after work starts', async () => {
  const employeeToken = await login('employee@example.test');
  const managerToken = await login('manager@example.test');
  const item = await Complaint.create({ title: 'Test issue title', description: 'A sufficiently detailed test issue.', category: ids.category._id, department: ids.it._id, employee: ids.employee._id });
  assert.equal((await request(`/complaints/${item.id}`, employeeToken, 'PATCH', { title: 'Updated issue title' })).status, 200);
  assert.equal((await request(`/complaints/${item.id}`, managerToken, 'PATCH', { status: 'In Progress' })).status, 200);
  assert.equal((await request(`/complaints/${item.id}`, employeeToken, 'PATCH', { title: 'Changed after start' })).status, 409);
});

test('super admin can create and manage organization records while employees are denied', async () => {
  const adminToken = await login('admin@example.test');
  const employeeToken = await login('employee@example.test');
  assert.equal((await request('/admin/departments', adminToken)).status, 200);
  assert.equal((await request('/admin/departments', employeeToken)).status, 403);

  const department = await request('/admin/departments', adminToken, 'POST', { name: 'Finance' });
  assert.equal(department.status, 201);
  const category = await request('/admin/categories', adminToken, 'POST', { name: 'Payroll', department: department.data._id });
  assert.equal(category.status, 201);
  const user = await request('/admin/users', adminToken, 'POST', { name: 'Finance Staff', email: 'finance@example.test', password: 'SafePass123!', role: 'Staff', department: department.data._id });
  assert.equal(user.status, 201);
  assert.equal(user.data.role, 'Staff');
  const users = await request('/admin/users', adminToken);
  assert.equal(users.status, 200);
  assert.ok(users.data.some(record => record.email === 'finance@example.test'));
});
