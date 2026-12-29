const Engineer = require('../models/Engineer');

async function findEngineerForUser(user) {
  if (!user) return null;
  const email = user.email?.toLowerCase();
  const query = email
    ? { $or: [{ user: user._id }, { email }] }
    : { user: user._id };

  const engineer = await Engineer.findOne(query);
  // Lazily backfill explicit FK link when matched by legacy email
  if (engineer && !engineer.user && user._id) {
    Engineer.updateOne({ _id: engineer._id, user: null }, { $set: { user: user._id } }).catch(() => {});
  }
  return engineer;
}

module.exports = { findEngineerForUser };
