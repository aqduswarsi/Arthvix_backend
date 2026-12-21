const jwt = require('jsonwebtoken');
const User = require('../models/user');
const Member = require('../models/member');
const { ensureAdminReferral, generateUniqueCode } = require('../utils/referral');

const resolveRegistrationReferrer = async (requestedCode) => {
  const admin = await User.findOne({ role: 'admin' });
  if (!admin) throw new Error('Admin referral account is not configured.');

  const adminCode = await ensureAdminReferral(admin);
  const code = String(requestedCode || '').trim().toUpperCase();
  if (!code || code === adminCode) {
    return { referrer: admin, referredByModel: 'user', referralCode: adminCode, isDefault: true };
  }

  const userReferrer = await User.findOne({ $or: [{ referral_id: code }, { referralCode: code }] });
  if (userReferrer) {
    const referralId = userReferrer.referral_id || userReferrer.referralCode;
    return { referrer: userReferrer, referredByModel: 'user', referralCode: referralId, isDefault: false };
  }

  const memberReferrer = await Member.findOne({ $or: [{ referral_id: code }, { referralCode: code }] });
  if (memberReferrer) {
    const referralId = memberReferrer.referral_id || memberReferrer.referralCode;
    return { referrer: memberReferrer, referredByModel: 'Member', referralCode: referralId, isDefault: false };
  }

  throw new Error('Referral code is invalid.');
};

exports.getRegistrationReferral = async (req, res) => {
  try {
    const resolved = await resolveRegistrationReferrer(req.query.referralCode);
    return res.status(200).json({
      success: true,
      referralCode: resolved.referralCode,
      referralName: resolved.referrer.name,
      referralType: resolved.referredByModel === 'Member' ? 'member' : resolved.referrer.role,
      isDefaultAdminReferral: resolved.isDefault
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

const signToken = (id, role) =>
  jwt.sign(
    { id, role },
    process.env.JWT_SECRET,
    {
      expiresIn: String(process.env.JWT_EXPIRES_IN || '7d').trim(),
    }
  );

exports.register = async (req, res) => {
  try {
    const { name, email, phone, state, password, referralCode } = req.body;
    if (!name || !email || !phone || !state || !password) {
      return res.status(400).json({ message: 'Name, email, phone, state, and password are required.' });
    }
    if (typeof phone !== 'string' || !/^[0-9]{10}$/.test(phone)) {
      return res.status(400).json({ message: 'Phone must be a 10-digit number.' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedName = String(name).trim();
    const normalizedState = String(state).trim();
    const [existingEmail, existingUserPhone, existingMemberPhone] = await Promise.all([
      User.findOne({ email: normalizedEmail }),
      User.findOne({ phone }),
      Member.findOne({ phone })
    ]);
    if (existingEmail) return res.status(409).json({ message: 'An account with this email already exists.' });
    if (existingUserPhone || existingMemberPhone) {
      return res.status(409).json({ message: 'An account with this phone number already exists.' });
    }

    const resolved = await resolveRegistrationReferrer(referralCode);
    const ownReferralCode = await generateUniqueCode('REF');
    const user = await User.create({
      name,
      email: normalizedEmail,
      phone,
      state: normalizedState,
      password,
      referralCode: ownReferralCode,
      referral_id: ownReferralCode,
      added_by: resolved.referralCode,
      referredBy: resolved.referrer._id,
      referredByModel: resolved.referredByModel
    });
    const token = signToken(user._id, user.role);

    res.status(201).json({
      token,
      user: {
        id: user._id,
        name: normalizedName,
        email: user.email,
        phone: user.phone,
        state: user.state,
        role: user.role,
        referralCode: user.referralCode,
        referredByCode: resolved.referralCode,
        referredByName: resolved.referrer.name
      },
    });
  } catch (err) {
    res.status(err.message === 'Admin referral account is not configured.' ? 503 : 400).json({ message: err.message });
  }
};

const handleLogin = async (req, res, requiredRole) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Enter your email and password.' });
    }

    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (
      !user ||
      !(await user.comparePassword(password)) ||
      user.role !== requiredRole
    ) {
      return res.status(401).json({
        message: requiredRole === 'admin'
          ? 'The admin email or password is incorrect.'
          : 'The email or password is incorrect.',
      });
    }

    const token = signToken(user._id, user.role);
    res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.login = (req, res) => handleLogin(req, res, 'user');
exports.adminLogin = (req, res) => handleLogin(req, res, 'admin');

exports.me = async (req, res) => {
  res.json({ user: req.user });
};
