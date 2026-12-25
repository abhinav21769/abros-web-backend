require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../src/models/user.model");

async function main() {
  const [, , username, password, name, role = "viewer"] = process.argv;

  if (!username || !password || !User.ROLES.includes(role)) {
    console.error(
      "Usage: node scripts/create-user.js <username> <password> [name] [admin|viewer]\n" +
        "An admin can do everything. A viewer, the default, can only look.",
    );
    process.exit(1);
  }

  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set in .env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);

  const existing = await User.findOne({ username: username.toLowerCase() });
  if (existing) {
    console.error(`User "${username}" already exists.`);
    process.exit(1);
  }

  const user = await User.create({
    username,
    password,
    name,
    role,
  });

  console.log(
    `User created: ${user.username}${user.name ? ` (${user.name})` : ""}, ${user.role}`,
  );
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
