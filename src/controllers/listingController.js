const pool = require('../config/db');

// GET /api/listings  — Feed mit Pagination + Filter
const getFeed = async (req, res) => {
  const { page = 1, limit = 20, category, min_price, max_price, condition, search } = req.query;
  const offset = (page - 1) * limit;

  const conditions = ["l.status = 'active'"];
  const params = [];
  let i = 1;

  if (category)  { conditions.push(`l.category = $${i++}`);  params.push(category); }
  if (condition) { conditions.push(`l.condition = $${i++}`); params.push(condition); }
  if (min_price) { conditions.push(`l.price >= $${i++}`);    params.push(min_price); }
  if (max_price) { conditions.push(`l.price <= $${i++}`);    params.push(max_price); }
  if (search)    {
    conditions.push(`(l.title ILIKE $${i} OR l.brand ILIKE $${i})`);
    params.push(`%${search}%`); i++;
  }

  params.push(limit, offset);

  try {
    const { rows } = await pool.query(
      `SELECT l.*, u.username, u.avatar_url, u.avg_rating, u.is_verified
       FROM listings l
       JOIN users u ON l.seller_id = u.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY l.created_at DESC
       LIMIT $${i++} OFFSET $${i}`,
      params
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// GET /api/listings/:id
const getListing = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT l.*, u.username, u.avatar_url, u.avg_rating, u.is_verified, u.city AS seller_city
       FROM listings l
       JOIN users u ON l.seller_id = u.id
       WHERE l.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Artikel nicht gefunden.' });

    // View-Counter erhöhen
    await pool.query('UPDATE listings SET views = views + 1 WHERE id = $1', [req.params.id]);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// POST /api/listings  (auth required)
const createListing = async (req, res) => {
  const { title, description, price, category, size, brand, condition, image_urls } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO listings (seller_id, title, description, price, category, size, brand, condition, image_urls)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [req.user.id, title, description, price, category, size, brand, condition, image_urls]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// PUT /api/listings/:id  (auth + owner required)
const updateListing = async (req, res) => {
  const { title, description, price, category, size, brand, condition, image_urls, status } = req.body;
  try {
    const check = await pool.query('SELECT seller_id FROM listings WHERE id = $1', [req.params.id]);
    if (!check.rows[0]) return res.status(404).json({ error: 'Artikel nicht gefunden.' });
    if (check.rows[0].seller_id !== req.user.id) return res.status(403).json({ error: 'Kein Zugriff.' });

    const { rows } = await pool.query(
      `UPDATE listings SET
        title       = COALESCE($1, title),
        description = COALESCE($2, description),
        price       = COALESCE($3, price),
        category    = COALESCE($4, category),
        size        = COALESCE($5, size),
        brand       = COALESCE($6, brand),
        condition   = COALESCE($7, condition),
        image_urls  = COALESCE($8, image_urls),
        status      = COALESCE($9, status),
        updated_at  = NOW()
       WHERE id = $10
       RETURNING *`,
      [title, description, price, category, size, brand, condition, image_urls, status, req.params.id]
    );
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// DELETE /api/listings/:id  (auth + owner required)
const deleteListing = async (req, res) => {
  try {
    const check = await pool.query('SELECT seller_id FROM listings WHERE id = $1', [req.params.id]);
    if (!check.rows[0]) return res.status(404).json({ error: 'Artikel nicht gefunden.' });
    if (check.rows[0].seller_id !== req.user.id) return res.status(403).json({ error: 'Kein Zugriff.' });

    await pool.query("UPDATE listings SET status = 'deleted' WHERE id = $1", [req.params.id]);
    res.json({ message: 'Artikel gelöscht.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// GET /api/listings/user/:userId
const getUserListings = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM listings WHERE seller_id = $1 AND status != 'deleted' ORDER BY created_at DESC`,
      [req.params.userId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { getFeed, getListing, createListing, updateListing, deleteListing, getUserListings };
