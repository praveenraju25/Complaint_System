import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Department, Category } from './models.js';

if (!process.env.MONGODB_URI || !process.env.SEED_PASSWORD || process.env.SEED_PASSWORD.length < 10) {
  console.error('Set MONGODB_URI and a SEED_PASSWORD of at least 10 characters in server/.env.');
  process.exit(1);
}
await mongoose.connect(process.env.MONGODB_URI);
try {
  const it = await Department.findOneAndUpdate({ name: 'IT Services' }, { name: 'IT Services' }, { upsert: true, new: true, setDefaultsOnInsert: true });
  const facilities = await Department.findOneAndUpdate({ name: 'Facilities' }, { name: 'Facilities' }, { upsert: true, new: true, setDefaultsOnInsert: true });
  const passwordHash = await bcrypt.hash(process.env.SEED_PASSWORD, 12);
  const accounts = [
    ['Ananya Sharma', 'employee@example.test', 'Employee', null],
    ['Rahul Mehta', 'rahul.staff@example.test', 'Staff', it._id],
    ['Priya Singh', 'priya.staff@example.test', 'Staff', facilities._id],
    ['Vikram Joshi', 'manager@example.test', 'Department Manager', it._id],
    ['Super Admin', 'admin@example.test', 'Super Admin', null],
  ];
  for (const [name, email, role, department] of accounts) {
    await User.findOneAndUpdate({ email }, { name, email, role, department, passwordHash, active: true }, { upsert: true, new: true, setDefaultsOnInsert: true });
  }
  await Department.findByIdAndUpdate(it._id, { manager: await User.findOne({ email: 'manager@example.test' }).then(u => u._id) });
  for (const [name, department] of [['Network & Internet', it], ['Account & Access', it], ['Software Request', it], ['Classroom Equipment', facilities], ['Building Maintenance', facilities], ['Other', it]]) {
    await Category.findOneAndUpdate({ name, department: department._id }, { name, department: department._id, active: true }, { upsert: true, new: true, setDefaultsOnInsert: true });
  }
  console.log('Seed data ready. Demo accounts use the SEED_PASSWORD from server/.env.');
} finally { await mongoose.disconnect(); }
