require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const pool = require('./config/db');
const { stripeWebhook } = require('./controllers/orderController');
const {
  userRouter, listingRouter, orderRouter,
  chatRouter, reviewRouter
} = require('./routes/index');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_URL, credentials: true },
});

// ─── Stripe Webhook (raw body BEVOR json-parser) ───────────────
app.post(
  '/api/orders/webhook',
  express.raw({ type: 'application/json' }),
  (req, res, next) => { req.rawBody = req.body; next(); },
  stripeWebhook
);

// ─── Middleware ────────────────────────────────────────────────
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────
app.use('/api/users',    userRouter);
app.use('/api/listings', listingRouter);
app.use('/api/orders',   orderRouter);
app.use('/api/chat',     chatRouter);
app.use('/api/reviews',  reviewRouter);

app.get('/health', (req, res) => res.json({ status: 'ok', timestamp: new Date() }));

// ─── Socket.io — Echtzeit-Chat ─────────────────────────────────
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Authentifizierung fehlgeschlagen.'));
  try {
    socket.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    next(new Error('Ungültiger Token.'));
  }
});

io.on('connection', (socket) => {
  console.log(`User verbunden: ${socket.user.username}`);

  // Raum für jede Konversation beitreten
  socket.on('join_conversation', (conversationId) => {
    socket.join(`conv:${conversationId}`);
  });

  // Nachricht senden
  socket.on('send_message', async ({ conversation_id, content }) => {
    try {
      const conv = await pool.query(
        'SELECT * FROM conversations WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2)',
        [conversation_id, socket.user.id]
      );
      if (!conv.rows[0]) return socket.emit('error', { message: 'Kein Zugriff.' });

      const { rows } = await pool.query(
        `INSERT INTO messages (conversation_id, sender_id, content)
         VALUES ($1, $2, $3) RETURNING *`,
        [conversation_id, socket.user.id, content]
      );
      await pool.query(
        'UPDATE conversations SET last_message_at = NOW() WHERE id = $1',
        [conversation_id]
      );

      const message = {
        ...rows[0],
        username: socket.user.username,
      };

      // An alle im Raum senden (inkl. Sender selbst)
      io.to(`conv:${conversation_id}`).emit('new_message', message);
    } catch (err) {
      socket.emit('error', { message: err.message });
    }
  });

  // Tipp-Indikator
  socket.on('typing', ({ conversation_id }) => {
    socket.to(`conv:${conversation_id}`).emit('user_typing', {
      user: socket.user.username,
    });
  });

  socket.on('disconnect', () => {
    console.log(`User getrennt: ${socket.user.username}`);
  });
});

// ─── Error Handler ─────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Interner Serverfehler.' });
});

// ─── Start ─────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 YourClosy Backend läuft auf Port ${PORT}`);
});
