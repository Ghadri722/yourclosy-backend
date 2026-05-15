const pool = require('../config/db');

// POST /api/reviews
const createReview = async (req, res) => {
  const { order_id, rating, comment } = req.body;
  const reviewer_id = req.user.id;

  try {
    const orderRes = await pool.query(
      `SELECT * FROM orders WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2) AND status = 'confirmed'`,
      [order_id, reviewer_id]
    );
    const order = orderRes.rows[0];
    if (!order) return res.status(400).json({ error: 'Bestellung nicht gefunden oder noch nicht abgeschlossen.' });

    // Reviewer bewertet den anderen
    const reviewee_id = reviewer_id === order.buyer_id ? order.seller_id : order.buyer_id;

    const { rows } = await pool.query(
      `INSERT INTO reviews (order_id, reviewer_id, reviewee_id, rating, comment)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [order_id, reviewer_id, reviewee_id, rating, comment]
    );

    // Durchschnittsbewertung des Bewerteten updaten
    await pool.query(
      `UPDATE users SET avg_rating = (
         SELECT ROUND(AVG(rating)::numeric, 2) FROM reviews WHERE reviewee_id = $1
       ) WHERE id = $1`,
      [reviewee_id]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Bewertung bereits abgegeben.' });
    res.status(500).json({ error: err.message });
  }
};

// GET /api/reviews/user/:userId
const getUserReviews = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.*, u.username AS reviewer_name, u.avatar_url AS reviewer_avatar
       FROM reviews r
       JOIN users u ON r.reviewer_id = u.id
       WHERE r.reviewee_id = $1
       ORDER BY r.created_at DESC`,
      [req.params.userId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { createReview, getUserReviews };
