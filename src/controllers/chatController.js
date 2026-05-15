const pool = require('../config/db');

// POST /api/chat/conversations  — Konversation starten oder bestehende finden
const getOrCreateConversation = async (req, res) => {
  const { listing_id, seller_id } = req.body;
  const buyer_id = req.user.id;

  if (buyer_id === seller_id) return res.status(400).json({ error: 'Kein Chat mit dir selbst.' });

  try {
    // Bestehende Konversation suchen
    const existing = await pool.query(
      `SELECT * FROM conversations WHERE listing_id = $1 AND buyer_id = $2 AND seller_id = $3`,
      [listing_id, buyer_id, seller_id]
    );
    if (existing.rows[0]) return res.json(existing.rows[0]);

    // Neue erstellen
    const { rows } = await pool.query(
      `INSERT INTO conversations (listing_id, buyer_id, seller_id)
       VALUES ($1, $2, $3) RETURNING *`,
      [listing_id, buyer_id, seller_id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// GET /api/chat/conversations  — Alle Konversationen des Users
const getConversations = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.*,
        l.title AS listing_title, l.image_urls[1] AS listing_image, l.price AS listing_price,
        buyer.username AS buyer_name, buyer.avatar_url AS buyer_avatar,
        seller.username AS seller_name, seller.avatar_url AS seller_avatar,
        (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message,
        (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND sender_id != $1 AND is_read = false)::int AS unread_count
       FROM conversations c
       JOIN listings l ON c.listing_id = l.id
       JOIN users buyer ON c.buyer_id = buyer.id
       JOIN users seller ON c.seller_id = seller.id
       WHERE c.buyer_id = $1 OR c.seller_id = $1
       ORDER BY c.last_message_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// GET /api/chat/conversations/:id/messages
const getMessages = async (req, res) => {
  const { page = 1, limit = 50 } = req.query;
  const offset = (page - 1) * limit;
  try {
    const conv = await pool.query(
      'SELECT * FROM conversations WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2)',
      [req.params.id, req.user.id]
    );
    if (!conv.rows[0]) return res.status(403).json({ error: 'Kein Zugriff.' });

    const { rows } = await pool.query(
      `SELECT m.*, u.username, u.avatar_url
       FROM messages m JOIN users u ON m.sender_id = u.id
       WHERE m.conversation_id = $1
       ORDER BY m.created_at ASC
       LIMIT $2 OFFSET $3`,
      [req.params.id, limit, offset]
    );

    // Als gelesen markieren
    await pool.query(
      `UPDATE messages SET is_read = true
       WHERE conversation_id = $1 AND sender_id != $2 AND is_read = false`,
      [req.params.id, req.user.id]
    );

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// POST /api/chat/conversations/:id/messages  — HTTP fallback (Socket.io bevorzugt)
const sendMessage = async (req, res) => {
  const { content } = req.body;
  try {
    const conv = await pool.query(
      'SELECT * FROM conversations WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2)',
      [req.params.id, req.user.id]
    );
    if (!conv.rows[0]) return res.status(403).json({ error: 'Kein Zugriff.' });

    const { rows } = await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, content)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, req.user.id, content]
    );
    await pool.query(
      'UPDATE conversations SET last_message_at = NOW() WHERE id = $1',
      [req.params.id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getOrCreateConversation, getConversations, getMessages, sendMessage };
