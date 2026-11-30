'use strict';

/**
 * Fortune is left alone (standing rule). Match the agent's name only,
 * never a phone number. "Fortune Credit" and similar names stay as they are.
 */
function isFortune(row = {}) {
  const names = [row.full_name, row.agent_name, row.name, row.company_name, row.payer_name];
  return names.some((value) => String(value || '').trim().toLowerCase() === 'fortune');
}

module.exports = { isFortune };
