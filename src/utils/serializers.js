/** The parts of a user that may leave the server. */
const toUserResponse = (user) => ({
  id: user._id,
  username: user.username,
  name: user.name,
  role: user.role,
  isActive: user.isActive,
  createdAt: user.createdAt,
});

module.exports = { toUserResponse };
