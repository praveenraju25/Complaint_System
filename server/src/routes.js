import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { User, Department, Category, Complaint, Notification, ComplaintHistory, Attachment } from './models.js';
import { authenticate, allow, canAccessComplaint } from './auth.js';

const router = Router();
const upload = multer({
  dest: path.resolve('uploads'),
  limits: { fileSize: 5 * 1024 * 1024, files: 3 },
  fileFilter: (_req, file, done) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const valid = (ext === '.pdf' && file.mimetype === 'application/pdf') || (['.png', '.jpg', '.jpeg'].includes(ext) && ['image/png', 'image/jpeg'].includes(file.mimetype));
    done(valid ? null : new Error('Only PDF, PNG and JPEG attachments are allowed.'), valid);
  },
});
const roles = ['Employee', 'Staff', 'Department Manager', 'Super Admin'];
async function history(complaint, actor, action, from = '', to = '', note = '') { await ComplaintHistory.create({ complaint, actor, action, from, to, note }); }
async function notify(recipient, complaint, message) { if (recipient) await Notification.create({ recipient, complaint, message }); }
function visibleFilter(user) {
  if (user.role === 'Super Admin') return {};
  if (user.role === 'Employee') return { employee: user._id };
  if (user.role === 'Staff') return { assignee: user._id };
  return { department: user.department };
}

router.post('/auth/register', async (req, res, next) => { try {
  const { name, email, password } = req.body;
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '') || (password || '').length < 10) return res.status(400).json({ error: 'Provide a name, valid email and password of at least 10 characters.' });
  if (await User.exists({ email: email.toLowerCase() })) return res.status(409).json({ error: 'An account with that email already exists.' });
  const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12), role: 'Employee' });
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '8h' });
  return res.status(201).json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
} catch (e) { next(e); } });
router.post('/auth/login', async (req, res, next) => { try {
  const user = await User.findOne({ email: (req.body.email || '').toLowerCase() });
  if (!user?.active || !await bcrypt.compare(req.body.password || '', user.passwordHash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '8h' });
  return res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role, department: user.department } });
} catch (e) { next(e); } });
router.get('/auth/me', authenticate, (req, res) => res.json({ user: req.user }));

router.get('/departments', authenticate, async (_req, res, next) => { try { res.json(await Department.find({ active: true }).sort('name')); } catch (e) { next(e); } });
router.get('/categories', authenticate, async (_req, res, next) => { try { res.json(await Category.find({ active: true }).populate('department', 'name').sort('name')); } catch (e) { next(e); } });
router.get('/users', authenticate, allow('Department Manager', 'Super Admin'), async (req, res, next) => { try {
  const filter = req.user.role === 'Department Manager' ? { department: req.user.department, role: 'Staff', active: true } : { active: true };
  res.json(await User.find(filter).select('name email role department').populate('department', 'name').sort('name'));
} catch (e) { next(e); } });
router.get('/admin/departments', authenticate, allow('Super Admin'), async (_req, res, next) => { try { res.json(await Department.find().populate('manager', 'name email').sort('name')); } catch (e) { next(e); } });
router.get('/admin/categories', authenticate, allow('Super Admin'), async (_req, res, next) => { try { res.json(await Category.find().populate('department', 'name').sort('name')); } catch (e) { next(e); } });
router.get('/admin/users', authenticate, allow('Super Admin'), async (_req, res, next) => { try { res.json(await User.find().select('name email role department active').populate('department', 'name').sort('name')); } catch (e) { next(e); } });
router.post('/attachments', authenticate, allow('Employee'), upload.array('files', 3), async (req, res, next) => { try {
  const saved = await Promise.all((req.files || []).map(f => Attachment.create({ owner: req.user._id, storageName: f.filename, name: path.basename(f.originalname), mimeType: f.mimetype, size: f.size })));
  res.status(201).json(saved.map(f => ({ id: f.id, name: f.name, url: `/api/files/${f.id}`, mimeType: f.mimeType, size: f.size })));
} catch (e) { next(e); } });
router.get('/files/:id', authenticate, async (req, res, next) => { try {
  const file = await Attachment.findById(req.params.id);
  if (!file) return res.status(404).json({ error: 'Attachment not found.' });
  if (file.complaint) { const c = await Complaint.findById(file.complaint); if (!c || !canAccessComplaint(req.user, c)) return res.status(403).json({ error: 'You cannot view this attachment.' }); }
  else if (String(file.owner) !== String(req.user._id) && req.user.role !== 'Super Admin') return res.status(403).json({ error: 'You cannot view this attachment.' });
  res.type(file.mimeType).set('Content-Disposition', `inline; filename="${file.name.replace(/[\"\\\r\n]/g, '_')}"`);
  createReadStream(path.resolve('uploads', file.storageName)).pipe(res);
} catch (e) { next(e); } });
router.post('/admin/users', authenticate, allow('Super Admin'), async (req, res, next) => { try {
  const { name, email, password, role, department } = req.body;
  if (!roles.includes(role) || !name?.trim() || (password || '').length < 10) return res.status(400).json({ error: 'Check name, role and password (10 characters minimum).' });
  const user = await User.create({ name, email, role, department: department || null, passwordHash: await bcrypt.hash(password, 12) });
  res.status(201).json({ id: user.id, name: user.name, email: user.email, role: user.role, department: user.department });
} catch (e) { next(e); } });
router.patch('/admin/users/:id', authenticate, allow('Super Admin'), async (req, res, next) => { try {
  const { name, role, department, active } = req.body;
  if (role !== undefined && !roles.includes(role)) return res.status(400).json({ error: 'Invalid role.' });
  const user = await User.findByIdAndUpdate(req.params.id, { ...(name !== undefined ? { name } : {}), ...(role !== undefined ? { role } : {}), ...(department !== undefined ? { department: department || null } : {}), ...(active !== undefined ? { active: Boolean(active) } : {}) }, { new: true, runValidators: true }).select('name email role department active');
  return user ? res.json(user) : res.status(404).json({ error: 'User not found.' });
} catch (e) { next(e); } });
router.post('/admin/departments', authenticate, allow('Super Admin'), async (req, res, next) => { try { res.status(201).json(await Department.create({ name: req.body.name })); } catch (e) { next(e); } });
router.patch('/admin/departments/:id', authenticate, allow('Super Admin'), async (req, res, next) => { try { const d = await Department.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true }); return d ? res.json(d) : res.status(404).json({ error: 'Department not found.' }); } catch (e) { next(e); } });
router.post('/admin/categories', authenticate, allow('Super Admin'), async (req, res, next) => { try { res.status(201).json(await Category.create({ name: req.body.name, department: req.body.department })); } catch (e) { next(e); } });
router.patch('/admin/categories/:id', authenticate, allow('Super Admin'), async (req, res, next) => { try { const c = await Category.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true }); return c ? res.json(c) : res.status(404).json({ error: 'Category not found.' }); } catch (e) { next(e); } });

router.get('/complaints', authenticate, async (req, res, next) => { try {
  const filter = { ...visibleFilter(req.user) };
  if (req.query.status) filter.status = req.query.status;
  const items = await Complaint.find(filter).populate('category', 'name').populate('department', 'name').populate('employee', 'name email').populate('assignee', 'name email').sort({ createdAt: -1 });
  res.json(items);
} catch (e) { next(e); } });
router.post('/complaints', authenticate, allow('Employee'), async (req, res, next) => { try {
  const { title, description, category, priority = 'Medium', attachments = [] } = req.body;
  const categoryDoc = await Category.findOne({ _id: category, active: true });
  if (!categoryDoc) return res.status(400).json({ error: 'Choose an active category.' });
  if (String(title || '').trim().length < 5 || String(title).length > 120 || String(description || '').trim().length < 10 || String(description).length > 4000) return res.status(400).json({ error: 'Title must be 5–120 characters and description 10–4000 characters.' });
  if (!['Low', 'Medium', 'High', 'Critical'].includes(priority)) return res.status(400).json({ error: 'Choose a valid priority.' });
  const attachmentIds = attachments.map(a => a?.id).filter(Boolean);
  const ownedFiles = await Attachment.find({ _id: { $in: attachmentIds }, owner: req.user._id, complaint: null });
  if (ownedFiles.length !== attachmentIds.length) return res.status(400).json({ error: 'An attachment is invalid or has already been submitted.' });
  const item = await Complaint.create({ title, description, category, department: categoryDoc.department, employee: req.user._id, priority, attachments: ownedFiles.map(a => ({ name: a.name, url: `/api/files/${a.id}`, mimeType: a.mimeType })) });
  await Attachment.updateMany({ _id: { $in: attachmentIds } }, { complaint: item._id });
  await history(item._id, req.user._id, 'Complaint submitted', '', 'Open');
  const manager = await Department.findById(categoryDoc.department).select('manager');
  await notify(manager?.manager, item._id, `A new complaint was submitted: ${item.title}`);
  return res.status(201).json(await item.populate(['category', 'department', 'employee']));
} catch (e) { next(e); } });
router.get('/complaints/:id', authenticate, async (req, res, next) => { try {
  const item = await Complaint.findById(req.params.id);
  if (!item) return res.status(404).json({ error: 'Complaint not found.' });
  if (!canAccessComplaint(req.user, item)) return res.status(403).json({ error: 'You cannot view this complaint.' });
  await item.populate(['category', 'department', { path: 'employee', select: 'name email' }, { path: 'assignee', select: 'name email' }]);
  const events = await ComplaintHistory.find({ complaint: item._id }).populate('actor', 'name role').sort('createdAt');
  return res.json({ complaint: item, history: events });
} catch (e) { next(e); } });
router.patch('/complaints/:id', authenticate, async (req, res, next) => { try {
  const item = await Complaint.findById(req.params.id);
  if (!item) return res.status(404).json({ error: 'Complaint not found.' });
  if (!canAccessComplaint(req.user, item)) return res.status(403).json({ error: 'You cannot change this complaint.' });
  let { title, description, category, priority, status, assignee, note } = req.body;
  const changed = async (field, value, action) => { const old = String(item[field] || ''); if (old !== String(value)) { item[field] = value; await history(item._id, req.user._id, action, old, String(value), note || ''); } };
  if (req.user.role === 'Employee') {
    if (!['Open', 'Reopened'].includes(item.status) && !(status === 'Reopened' && item.status === 'Closed')) return res.status(409).json({ error: 'You can only edit or cancel a complaint before work begins.' });
    if (title !== undefined) await changed('title', title, 'Title updated');
    if (description !== undefined) await changed('description', description, 'Description updated');
    if (category !== undefined) { const c = await Category.findOne({ _id: category, active: true }); if (!c) return res.status(400).json({ error: 'Choose an active category.' }); await changed('category', category, 'Category updated'); await changed('department', c.department, 'Department routing updated'); }
    if (priority !== undefined) { if (!['Low','Medium','High','Critical'].includes(priority)) return res.status(400).json({ error: 'Invalid priority.' }); await changed('priority', priority, 'Suggested priority updated'); }
    if (status === 'Cancelled') { await changed('status', 'Cancelled', 'Complaint cancelled'); item.cancelledAt = new Date(); }
    else if (status === 'Reopened' && item.status === 'Closed') { await changed('status', 'Reopened', 'Complaint reopened'); item.assignee = null; item.closedAt = null; const dep = await Department.findById(item.department); await notify(dep?.manager, item._id, `A complaint was reopened: ${item.title}`); }
    else if (status !== undefined) return res.status(400).json({ error: 'Employees may cancel an open complaint or reopen a closed complaint.' });
  } else {
    if (req.user.role === 'Staff' && status !== undefined && !['In Progress','Resolved'].includes(status)) return res.status(403).json({ error: 'Staff may mark assigned complaints In Progress or Resolved.' });
    if (req.user.role === 'Department Manager' && assignee !== undefined) { const staff = assignee ? await User.findOne({ _id: assignee, role: 'Staff', department: item.department, active: true }) : null; if (assignee && !staff) return res.status(400).json({ error: 'Assign an active staff member in this department.' }); await changed('assignee', assignee || null, 'Assignment changed'); if (staff) await notify(staff._id, item._id, `You were assigned complaint ${item.id || item._id}`); }
    if (['Department Manager','Super Admin'].includes(req.user.role) && priority !== undefined) { if (!['Low','Medium','High','Critical'].includes(priority)) return res.status(400).json({ error: 'Invalid priority.' }); await changed('priority', priority, 'Priority changed'); }
    if (status !== undefined) {
      if (!['Open','In Progress','Resolved','Closed','Reopened','Cancelled'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
      if (status === 'In Progress') item.workStartedAt ||= new Date();
      if (status === 'Resolved' || status === 'Closed') {
        const resolutionDetails = String(req.body.resolutionDetails || '').trim();
        if (req.user.role === 'Staff' && resolutionDetails.length < 5) return res.status(400).json({ error: 'Add resolution details (at least 5 characters) before resolving.' });
        if (resolutionDetails) { item.resolutionDetails = resolutionDetails; await history(item._id, req.user._id, 'Resolution details added', '', '', resolutionDetails); }
        item.resolvedAt ||= new Date(); status = 'Closed'; item.closedAt = new Date();
      }
      await changed('status', status, status === 'Closed' ? 'Complaint resolved and automatically closed' : 'Status changed');
      await notify(item.employee, item._id, status === 'Closed' ? `Your complaint was resolved: ${item.title}` : `Complaint status updated to ${status}: ${item.title}`);
    }
  }
  await item.save();
  return res.json(item);
} catch (e) { next(e); } });
router.get('/notifications', authenticate, async (req, res, next) => { try { res.json(await Notification.find({ recipient: req.user._id }).populate('complaint', 'title status').sort({ createdAt: -1 }).limit(100)); } catch (e) { next(e); } });
router.patch('/notifications/:id/read', authenticate, async (req, res, next) => { try { const n = await Notification.findOneAndUpdate({ _id: req.params.id, recipient: req.user._id }, { readAt: new Date() }, { new: true }); return n ? res.json(n) : res.status(404).json({ error: 'Notification not found.' }); } catch (e) { next(e); } });
router.get('/complaints/:id/history', authenticate, async (req, res, next) => { try { const c = await Complaint.findById(req.params.id); if (!c) return res.status(404).json({ error: 'Complaint not found.' }); if (!canAccessComplaint(req.user, c)) return res.status(403).json({ error: 'You cannot view this complaint.' }); return res.json(await ComplaintHistory.find({ complaint: c._id }).populate('actor', 'name role').sort('createdAt')); } catch (e) { next(e); } });

export default router;
