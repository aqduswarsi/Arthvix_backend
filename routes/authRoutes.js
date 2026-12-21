const router = require('express').Router();
const { register, login, me, getRegistrationReferral } = require('../controllers/authController');
const auth = require('../middleware/auth');

router.post('/register', register);
router.get('/register/referral', getRegistrationReferral);
router.post('/login', login);
router.get('/me', auth, me);

module.exports = router;
