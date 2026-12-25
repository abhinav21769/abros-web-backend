const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

// admin: full access. viewer: may look at everything and change nothing.
const ROLES = ["admin", "viewer"];

const MIN_PASSWORD_LENGTH = 10;
// bcrypt ignores everything past 72 bytes, so a longer password would only look
// stronger than it is.
const MAX_PASSWORD_BYTES = 72;

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, "Username is required"],
      trim: true,
      unique: true,
      lowercase: true,
      minlength: [3, "Username must be at least 3 characters"],
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      // Checked when a password is set, so shorter ones from before still work.
      minlength: [
        MIN_PASSWORD_LENGTH,
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      ],
      validate: {
        validator: (value) => Buffer.byteLength(value) <= MAX_PASSWORD_BYTES,
        message: "Password is too long",
      },
      select: false,
    },
    name: {
      type: String,
      trim: true,
    },
    role: {
      type: String,
      enum: ROLES,
      default: "viewer",
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    // Written into every login token. Raising it signs the user out everywhere.
    tokenVersion: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);

userSchema.pre("save", async function hashPassword(next) {
  if (!this.isModified("password")) {
    return next();
  }

  this.password = await bcrypt.hash(this.password, 12);
  if (!this.isNew) {
    this.tokenVersion = (this.tokenVersion || 0) + 1;
  }
  return next();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

const User = mongoose.model("User", userSchema);

module.exports = User;
module.exports.ROLES = ROLES;
