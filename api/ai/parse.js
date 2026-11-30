const { handleRequest } = require('../../lib/app');

module.exports = function handler(req, res) {
  return handleRequest(req, res);
};
