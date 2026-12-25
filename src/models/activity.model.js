const mongoose = require("mongoose");

const changeSchema = new mongoose.Schema(
  {
    field: { type: String, required: true },
    from: mongoose.Schema.Types.Mixed,
    to: mongoose.Schema.Types.Mixed,
  },
  { _id: false },
);

// Who did what, and when. Entries are only ever added: nothing in the app edits
// or removes them, and they outlive the bill or user they are about.
const activitySchema = new mongoose.Schema(
  {
    subject: { type: String, enum: ["bill", "user"], required: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Bill number or username, kept here because the record itself may be gone.
    label: { type: String, required: true, trim: true },
    action: {
      type: String,
      enum: ["created", "updated", "deleted", "password"],
      required: true,
    },
    billType: { type: String, enum: ["sale", "purchase"] },
    actor: {
      user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      name: { type: String, required: true },
    },
    changes: { type: [changeSchema], default: undefined },
    // The whole bill as it was, kept when it is deleted.
    snapshot: mongoose.Schema.Types.Mixed,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activitySchema.index({ createdAt: -1 });
activitySchema.index({ subject: 1, createdAt: -1 });

module.exports = mongoose.model("Activity", activitySchema);
