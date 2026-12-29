const { isValidObjectId } = require('../utils/validators');

function validateObjectId(...paramNames) {
  return (req, res, next) => {
    for (const name of paramNames) {
      const value = req.params[name];
      if (!isValidObjectId(value)) {
        return res.status(400).json({ message: `Invalid ${name} identifier.` });
      }
    }
    next();
  };
}

module.exports = { validateObjectId };
