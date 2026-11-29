import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from './index.js';
import { User, Department, Category } from './models.js';

process.env.JWT_SECRET ||= 'local-demo-only-secret-change-before-deployment';
const demoPassword = 'DemoPass123!';
const mongo = await MongoMemoryServer.create();

try {
  await mongoose.connect(mongo.getUri());
  const [it, facilities] = await Department.create([{ name: 'IT Services' }, { name: 'Facilities' }]);
  const passwordHash = await bcrypt.hash(demoPassword, 10);
  const [employee, itStaff, facilityStaff, manager, admin] = await User.create([
    { name: 'Ananya Sharma', email: 'employee@example.test', role: 'Employee', passwordHash },
    { name: 'Rahul Mehta', email: 'rahul.staff@example.test', role: 'Staff', department: it._id, passwordHash },
    { name: 'Priya Singh', email: 'priya.staff@example.test', role: 'Staff', department: facilities._id, passwordHash },
    { name: 'Vikram Joshi', email: 'manager@example.test', role: 'Department Manager', department: it._id, passwordHash },
    { name: 'Super Admin', email: 'admin@example.test', role: 'Super Admin', passwordHash },
  ]);
  it.manager = manager._id;
  await it.save();
  await Category.create([
    { name: 'Network & Internet', department: it._id },
    { name: 'Account & Access', department: it._id },
    { name: 'Software Request', department: it._id },
    { name: 'Classroom Equipment', department: facilities._id },
    { name: 'Building Maintenance', department: facilities._id },
    { name: 'Other', department: it._id },
  ]);
  const port = Number(process.env.PORT || 5000);
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`Demo API ready at http://127.0.0.1:${port}`);
    console.log(`Demo accounts use password: ${demoPassword}`);
    console.log('Demo data is temporary and will be erased when this process stops.');
  });
  const stop = async () => {
    server.close();
    await mongoose.disconnect();
    await mongo.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  console.error('Demo startup failed:', error);
  await mongoose.disconnect().catch(() => {});
  await mongo.stop();
  process.exit(1);
}
 