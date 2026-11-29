import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';

const { Schema, model } = mongoose;
const userSchema = new Schema({ name: { type: String, required: true, trim: true }, email: { type: String, required: true, unique: true, lowercase: true, trim: true }, passwordHash: { type: String, required: true }, role: { type: String, enum: ['Employee', 'Staff', 'Department Manager', 'Super Admin'], required: true }, department: { type: Schema.Types.ObjectId, ref: 'Department', default: null }, active: { type: Boolean, default: true } }, { timestamps: true });
const departmentSchema = new Schema({ name: { type: String, required: true, unique: true, trim: true }, manager: { type: Schema.Types.ObjectId, ref: 'User', default: null }, active: { type: Boolean, default: true } }, { timestamps: true });
const categorySchema = new Schema({ name: { type: String, required: true, trim: true }, department: { type: Schema.Types.ObjectId, ref: 'Department', required: true }, active: { type: Boolean, default: true } }, { timestamps: true });
const complaintSchema = new Schema({ complaintNumber: { type: String, unique: true, index: true }, title: { type: String, required: true, trim: true, maxlength: 120 }, description: { type: String, required: true, trim: true, maxlength: 4000 }, category: { type: Schema.Types.ObjectId, ref: 'Category', required: true }, department: { type: Schema.Types.ObjectId, ref: 'Department', required: true }, employee: { type: Schema.Types.ObjectId, ref: 'User', required: true }, assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null }, priority: { type: String, enum: ['Low', 'Medium', 'High', 'Critical'], default: 'Medium' }, status: { type: String, enum: ['Open', 'In Progress', 'Resolved', 'Closed', 'Reopened', 'Cancelled'], default: 'Open' }, resolutionDetails: { type: String, default: '', maxlength: 2000 }, attachments: [{ name: String, url: String, mimeType: String }], workStartedAt: { type: Date, default: null }, resolvedAt: { type: Date, default: null }, closedAt: { type: Date, default: null }, cancelledAt: { type: Date, default: null } }, { timestamps: true });
complaintSchema.pre('validate', function assignComplaintNumber(next) {
  if (!this.complaintNumber) this.complaintNumber = `CMP-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;
  next();
});
complaintSchema.index({ department: 1, status: 1, createdAt: -1 });
const notificationSchema = new Schema({ recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true }, complaint: { type: Schema.Types.ObjectId, ref: 'Complaint', required: true }, message: { type: String, required: true }, readAt: { type: Date, default: null } }, { timestamps: true });
const historySchema = new Schema({ complaint: { type: Schema.Types.ObjectId, ref: 'Complaint', required: true }, actor: { type: Schema.Types.ObjectId, ref: 'User', required: true }, action: { type: String, required: true }, from: String, to: String, note: String }, { timestamps: true });
const attachmentSchema = new Schema({ owner: { type: Schema.Types.ObjectId, ref: 'User', required: true }, complaint: { type: Schema.Types.ObjectId, ref: 'Complaint', default: null }, storageName: { type: String, required: true }, name: { type: String, required: true }, mimeType: { type: String, required: true }, size: { type: Number, required: true } }, { timestamps: true });

export const User = model('User', userSchema);
export const Department = model('Department', departmentSchema);
export const Category = model('Category', categorySchema);
export const Complaint = model('Complaint', complaintSchema);
export const Notification = model('Notification', notificationSchema);
export const ComplaintHistory = model('ComplaintHistory', historySchema);
export const Attachment = model('Attachment', attachmentSchema);
