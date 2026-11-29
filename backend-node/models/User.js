const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: false }, // Optional for social logins
  role: { type: String, default: 'user' },
  avatar: { type: String, default: null },
  lastLogin: { type: Date, default: null },
  googleId: { type: String, default: null },
  facebookId: { type: String, default: null },
  // Các trường phục vụ chức năng đăng ký (Subscription) & do luong token AI
  plan: { type: String, enum: ['free', 'premium', 'business', 'api', 'platform-api'], default: 'free' },
  scanCount: { type: Number, default: 0 },
  freeLifetimeUsed: { type: Number, default: 0 },
  lastScanReset: { type: Date, default: null },
  subscriptionExpires: { type: Date, default: null },
  totalTokensUsed: { type: Number, default: 0 },
  totalEstimatedCostVnd: { type: Number, default: 0 }
}, {
  timestamps: true
});

const UserModel = mongoose.models.User || mongoose.model('User', userSchema);

// Đảm bảo tương thích ngược với API hiện tại (trả về id thay vì _id)
function formatUser(userDoc) {
  if (!userDoc) return null;
  const obj = userDoc.toObject ? userDoc.toObject() : userDoc;
  obj.id = obj._id ? obj._id.toString() : obj.id;
  delete obj._id;
  delete obj.__v;
  // Cung cấp cờ hasPassword và socialProvider để frontend hiển thị đúng UX
  obj.hasPassword = !!obj.password;
  obj.isSocialAccount = !!(obj.googleId || obj.facebookId);
  obj.socialProvider = obj.googleId ? 'Google' : (obj.facebookId ? 'Facebook' : null);
  delete obj.password;
  // Mặc định gói Free và số lượt quét nếu chưa có trong DB
  if (!obj.plan) obj.plan = 'free';
  if (obj.scanCount === undefined || obj.scanCount === null) obj.scanCount = 0;
  if (obj.freeLifetimeUsed === undefined || obj.freeLifetimeUsed === null) obj.freeLifetimeUsed = 0;
  if (obj.totalTokensUsed === undefined || obj.totalTokensUsed === null) obj.totalTokensUsed = 0;
  if (obj.totalEstimatedCostVnd === undefined || obj.totalEstimatedCostVnd === null) obj.totalEstimatedCostVnd = 0;
  return obj;
}

// Chuyển logic service cũ vào đây để không phải sửa route
async function findUserByEmail(email) {
  const user = await UserModel.findOne({ email: email.toLowerCase() });
  return formatUser(user);
}

async function findUserById(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const user = await UserModel.findById(id);
  return formatUser(user);
}

async function createUser(email, password, name = '') {
  try {
    const existing = await UserModel.findOne({ email: email.toLowerCase() });
    if (existing) {
      return { success: false, error: 'Email đã được sử dụng' };
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = await UserModel.create({
      email: email.toLowerCase(),
      password: hashedPassword,
      name: name || email.split('@')[0],
      role: 'user'
    });

    const userObj = formatUser(newUser);
    delete userObj.password;
    return { success: true, user: userObj };
  } catch (error) {
    console.error('createUser error:', error);
    return { success: false, error: 'Lỗi khi tạo tài khoản' };
  }
}

async function verifyLogin(email, password) {
  try {
    const user = await UserModel.findOne({ email: email.toLowerCase() });
    if (!user) {
      return { success: false, error: 'Email không tồn tại' };
    }

    if (!user.password) {
      return { success: false, error: 'Tài khoản này được tạo qua Google hoặc Facebook. Vui lòng sử dụng tính năng đăng nhập mạng xã hội tương ứng.' };
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return { success: false, error: 'Mật khẩu không đúng' };
    }

    user.lastLogin = new Date();
    await user.save();

    const userObj = formatUser(user);
    delete userObj.password;
    return { success: true, user: userObj };
  } catch (error) {
    console.error('verifyLogin error:', error);
    return { success: false, error: 'Lỗi khi đăng nhập' };
  }
}

async function updateUser(id, updates) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  const { id: _id, email, password, ...safeUpdates } = updates;

  const user = await UserModel.findByIdAndUpdate(id, safeUpdates, { new: true });
  const userObj = formatUser(user);
  if (userObj) delete userObj.password;
  return userObj;
}

async function findOrCreateSocialUser(profile) {
  try {
    const { email, name, avatar, provider, providerId } = profile;

    // Tìm user bằng email
    let user = await UserModel.findOne({ email: email.toLowerCase() });

    if (user) {
      // Nếu user đã tồn tại, cập nhật providerId nếu chưa có
      if (provider === 'google' && !user.googleId) {
        user.googleId = providerId;
      } else if (provider === 'facebook' && !user.facebookId) {
        user.facebookId = providerId;
      }

      // Cập nhật avatar nếu user chưa có
      if (avatar && !user.avatar) {
        user.avatar = avatar;
      }

      // Cập nhật tên từ Google/Facebook nếu user chưa có tên
      if (name && !user.name) {
        user.name = name;
      }

      user.lastLogin = new Date();
      await user.save();
    } else {
      // Tạo user mới
      user = await UserModel.create({
        email: email.toLowerCase(),
        name: name || email.split('@')[0],
        avatar: avatar || null,
        role: 'user',
        googleId: provider === 'google' ? providerId : null,
        facebookId: provider === 'facebook' ? providerId : null,
        lastLogin: new Date()
      });
    }

    const userObj = formatUser(user);
    if (userObj.password) delete userObj.password;
    return { success: true, user: userObj };
  } catch (error) {
    console.error('findOrCreateSocialUser error:', error);
    return { success: false, error: 'Lỗi khi xử lý đăng nhập mạng xã hội' };
  }
}

module.exports = {
  UserModel,
  findUserByEmail,
  findUserById,
  createUser,
  verifyLogin,
  updateUser,
  findOrCreateSocialUser
};
