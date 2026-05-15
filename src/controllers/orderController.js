const pool = require('../config/db');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const FEE_PERCENT = parseFloat(process.env.PLATFORM_FEE_PERCENT || '8') / 100;

// POST /api/orders  — Kaufprozess starten, Stripe PaymentIntent erstellen
const createOrder = async (req, res) => {
  const { listing_id, shipping_address } = req.body;
  const buyer_id = req.user.id;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const listingRes = await client.query(
      `SELECT l.*, u.stripe_account_id FROM listings l
       JOIN users u ON l.seller_id = u.id
       WHERE l.id = $1 AND l.status = 'active'`,
      [listing_id]
    );
    const listing = listingRes.rows[0];
    if (!listing) return res.status(404).json({ error: 'Artikel nicht verfügbar.' });
    if (listing.seller_id === buyer_id) return res.status(400).json({ error: 'Eigener Artikel.' });

    const amount      = parseFloat(listing.price);
    const fee         = Math.round(amount * FEE_PERCENT * 100) / 100;
    const payout      = Math.round((amount - fee) * 100) / 100;

    // Stripe PaymentIntent (Betrag in Cent)
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100),
      currency: 'eur',
      metadata: { listing_id, buyer_id, seller_id: listing.seller_id },
      application_fee_amount: Math.round(fee * 100),
      transfer_data: listing.stripe_account_id
        ? { destination: listing.stripe_account_id }
        : undefined,
    });

    // Artikel reservieren
    await client.query("UPDATE listings SET status = 'reserved' WHERE id = $1", [listing_id]);

    const orderRes = await client.query(
      `INSERT INTO orders
         (listing_id, buyer_id, seller_id, amount, platform_fee, seller_payout, stripe_payment_id, shipping_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [listing_id, buyer_id, listing.seller_id, amount, fee, payout, paymentIntent.id, JSON.stringify(shipping_address)]
    );

    await client.query('COMMIT');
    res.status(201).json({
      order: orderRes.rows[0],
      client_secret: paymentIntent.client_secret,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// POST /api/orders/webhook  — Stripe Webhook (Zahlung bestätigt)
const stripeWebhook = async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.status(400).send('Webhook Fehler.');
  }

  if (event.type === 'payment_intent.succeeded') {
    const pi = event.data.object;
    await pool.query(
      `UPDATE orders SET status = 'paid', paid_at = NOW()
       WHERE stripe_payment_id = $1`,
      [pi.id]
    );
    await pool.query(
      `UPDATE listings SET status = 'sold'
       WHERE id = (SELECT listing_id FROM orders WHERE stripe_payment_id = $1)`,
      [pi.id]
    );
  }

  if (event.type === 'payment_intent.payment_failed') {
    const pi = event.data.object;
    await pool.query(
      `UPDATE orders SET status = 'cancelled' WHERE stripe_payment_id = $1`,
      [pi.id]
    );
    await pool.query(
      `UPDATE listings SET status = 'active'
       WHERE id = (SELECT listing_id FROM orders WHERE stripe_payment_id = $1)`,
      [pi.id]
    );
  }

  res.json({ received: true });
};

// PUT /api/orders/:id/ship  — Verkäufer markiert als versendet
const markShipped = async (req, res) => {
  const { tracking_number } = req.body;
  try {
    const check = await pool.query('SELECT seller_id, status FROM orders WHERE id = $1', [req.params.id]);
    const order = check.rows[0];
    if (!order) return res.status(404).json({ error: 'Bestellung nicht gefunden.' });
    if (order.seller_id !== req.user.id) return res.status(403).json({ error: 'Kein Zugriff.' });
    if (order.status !== 'paid') return res.status(400).json({ error: 'Bestellung noch nicht bezahlt.' });

    const { rows } = await pool.query(
      `UPDATE orders SET status = 'shipped', shipped_at = NOW(), tracking_number = $1
       WHERE id = $2 RETURNING *`,
      [tracking_number, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// PUT /api/orders/:id/confirm  — Käufer bestätigt Empfang, Auszahlung wird ausgelöst
const confirmDelivery = async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRes = await client.query(
      'SELECT * FROM orders WHERE id = $1', [req.params.id]
    );
    const order = orderRes.rows[0];
    if (!order) return res.status(404).json({ error: 'Bestellung nicht gefunden.' });
    if (order.buyer_id !== req.user.id) return res.status(403).json({ error: 'Kein Zugriff.' });
    if (order.status !== 'shipped') return res.status(400).json({ error: 'Artikel noch nicht versendet.' });

    // Auszahlung an Verkäufer (wenn kein direktes Stripe Connect genutzt)
    const sellerRes = await client.query('SELECT stripe_account_id FROM users WHERE id = $1', [order.seller_id]);
    const sellerAccount = sellerRes.rows[0]?.stripe_account_id;
    if (sellerAccount) {
      const transfer = await stripe.transfers.create({
        amount: Math.round(order.seller_payout * 100),
        currency: 'eur',
        destination: sellerAccount,
        transfer_group: order.id,
      });
      await client.query(
        'UPDATE orders SET stripe_transfer_id = $1 WHERE id = $2',
        [transfer.id, order.id]
      );
    }

    await client.query(
      `UPDATE orders SET status = 'confirmed', confirmed_at = NOW() WHERE id = $1`,
      [order.id]
    );
    await client.query(
      `UPDATE users SET total_sales = total_sales + 1 WHERE id = $1`,
      [order.seller_id]
    );

    await client.query('COMMIT');
    res.json({ message: 'Empfang bestätigt. Verkäufer wird ausgezahlt.' });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
};

// GET /api/orders/me/buying
const getMyPurchases = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.*, l.title, l.image_urls, u.username AS seller_name
       FROM orders o
       JOIN listings l ON o.listing_id = l.id
       JOIN users u ON o.seller_id = u.id
       WHERE o.buyer_id = $1
       ORDER BY o.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// GET /api/orders/me/selling
const getMySales = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.*, l.title, l.image_urls, u.username AS buyer_name
       FROM orders o
       JOIN listings l ON o.listing_id = l.id
       JOIN users u ON o.buyer_id = u.id
       WHERE o.seller_id = $1
       ORDER BY o.created_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { createOrder, stripeWebhook, markShipped, confirmDelivery, getMyPurchases, getMySales };
