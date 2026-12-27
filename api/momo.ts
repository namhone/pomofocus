import checkStatusHandler from './_lib/momo/check-status.js';
import createPaymentHandler from './_lib/momo/create-payment.js';
import ipnHandler from './_lib/momo/ipn.js';

export default async function handler(req: any, res: any) {
  const queryAction = Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action;
  const rawUrl = String(req.url || '');
  const action =
    queryAction ||
    (rawUrl.includes('/create-payment')
      ? 'create-payment'
      : rawUrl.includes('/check-status')
      ? 'check-status'
      : rawUrl.includes('/ipn')
      ? 'ipn'
      : '');

  if (action === 'create-payment') return createPaymentHandler(req, res);
  if (action === 'check-status') return checkStatusHandler(req, res);
  if (action === 'ipn') return ipnHandler(req, res);

  return res.status(404).json({ success: false, error: 'Unknown MoMo action' });
}
