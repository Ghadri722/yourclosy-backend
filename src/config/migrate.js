const pool = require('./db');

const migrate = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        username      VARCHAR(50) UNIQUE NOT NULL,
        email         VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        avatar_url    TEXT,
        bio           TEXT,
        city          VARCHAR(100),
        is_verified   BOOLEAN DEFAULT FALSE,
        avg_rating    NUMERIC(3,2) DEFAULT 0,
        total_sales   INTEGER DEFAULT 0,
        stripe_account_id TEXT,
        created_at    TIMESTAMP DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS listings (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        seller_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title        VARCHAR(100) NOT NULL,
        description  TEXT,
        price        NUMERIC(10,2) NOT NULL,
        category     VARCHAR(50) NOT NULL,
        size         VARCHAR(20),
        brand        VARCHAR(50),
        condition    VARCHAR(20) NOT NULL CHECK (condition IN ('new','very_good','good','fair')),
        image_urls   TEXT[] DEFAULT '{}',
        status       VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','sold','reserved','deleted')),
        views        INTEGER DEFAULT 0,
        created_at   TIMESTAMP DEFAULT NOW(),
        updated_at   TIMESTAMP DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        listing_id        UUID NOT NULL REFERENCES listings(id),
        buyer_id          UUID NOT NULL REFERENCES users(id),
        seller_id         UUID NOT NULL REFERENCES users(id),
        amount            NUMERIC(10,2) NOT NULL,
        platform_fee      NUMERIC(10,2) NOT NULL,
        seller_payout     NUMERIC(10,2) NOT NULL,
        status            VARCHAR(20) DEFAULT 'pending'
                            CHECK (status IN ('pending','paid','shipped','confirmed','cancelled','refunded')),
        stripe_payment_id TEXT,
        stripe_transfer_id TEXT,
        shipping_address  JSONB,
        tracking_number   VARCHAR(100),
        paid_at           TIMESTAMP,
        shipped_at        TIMESTAMP,
        confirmed_at      TIMESTAMP,
        created_at        TIMESTAMP DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS conversations (
        id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        listing_id      UUID REFERENCES listings(id) ON DELETE SET NULL,
        buyer_id        UUID NOT NULL REFERENCES users(id),
        seller_id       UUID NOT NULL REFERENCES users(id),
        last_message_at TIMESTAMP DEFAULT NOW(),
        created_at      TIMESTAMP DEFAULT NOW(),
        UNIQUE(listing_id, buyer_id, seller_id)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        sender_id       UUID NOT NULL REFERENCES users(id),
        content         TEXT NOT NULL,
        is_read         BOOLEAN DEFAULT FALSE,
        created_at      TIMESTAMP DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS reviews (
        id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        order_id     UUID NOT NULL REFERENCES orders(id),
        reviewer_id  UUID NOT NULL REFERENCES users(id),
        reviewee_id  UUID NOT NULL REFERENCES users(id),
        rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
        comment      TEXT,
        created_at   TIMESTAMP DEFAULT NOW(),
        UNIQUE(order_id, reviewer_id)
      );
    `);

    // Indexes für Performance
    await client.query(`CREATE INDEX IF NOT EXISTS idx_listings_seller ON listings(seller_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_listings_category ON listings(category);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id);`);

    await client.query('COMMIT');
    console.log('✅ Migration erfolgreich abgeschlossen.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Migration fehlgeschlagen:', err);
    throw err;
  } finally {
    client.release();
    pool.end();
  }
};

migrate();
