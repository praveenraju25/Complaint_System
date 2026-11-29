import jwt from 'jsonwebtoken';
import { User } from './models.js';

export async function authenticate(req, res, next) {
  try {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Sign in is required.' });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select('-passwordHash');
    if (!user || !user.active) return res.status(401).json({ error: 'This account is unavailable.' });
    req.user = user;
    next();
  } catch { return res.status(401).json({ error: 'Your session is invalid or expired.' }); }
}

export const allow = (...roles) => (req, res, next) => roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'You do not have permission to do this.' });

export function canAccessComplaint(user, complaint) {
  if (user.role === 'Super Admin') return true;
  if (user.role === 'Employee') return String(complaint.employee) === String(user._id);
  if (user.role === 'Staff') return String(complaint.assignee || '') === String(user._id);
  if (user.role === 'Department Manager') return String(complaint.department) === String(user.department);
  return false;
}
