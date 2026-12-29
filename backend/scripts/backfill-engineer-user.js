const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const Engineer = require('../models/Engineer');
const User = require('../models/User');

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is not set.');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI);
  const engineers = await Engineer.find({ user: null }).select('_id email');
  let linked = 0;

  for (const eng of engineers) {
    const user = await User.findOne({ email: eng.email.toLowerCase() }).select('_id').lean();
    if (user) {
      await Engineer.updateOne({ _id: eng._id, user: null }, { $set: { user: user._id } });
      linked++;
    }
  }

  console.log(`Backfill complete: ${linked}/${engineers.length} unlinked engineers linked to User accounts.`);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('Backfill failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
