# YourClosy — Backend API

Node.js + Express + PostgreSQL + Socket.io + Stripe Connect

## Setup

```bash
npm install
cp .env.example .env        # Variablen ausfüllen
node src/config/migrate.js  # Datenbank-Tabellen erstellen
npm run dev                 # Entwicklungsserver starten
```

---

## API-Übersicht

### Auth
| Methode | Route | Auth | Beschreibung |
|---------|-------|------|--------------|
| POST | `/api/users/register` | — | Registrierung |
| POST | `/api/users/login` | — | Login → JWT |
| GET | `/api/users/:id` | — | Profil anzeigen |
| PUT | `/api/users/me` | ✓ | Profil bearbeiten |

### Listings (Artikel)
| Methode | Route | Auth | Beschreibung |
|---------|-------|------|--------------|
| GET | `/api/listings` | — | Feed (Filter: category, condition, min_price, max_price, search, page) |
| GET | `/api/listings/:id` | — | Artikel-Detail |
| GET | `/api/listings/user/:userId` | — | Artikel eines Users |
| POST | `/api/listings` | ✓ | Artikel erstellen |
| PUT | `/api/listings/:id` | ✓ | Artikel bearbeiten |
| DELETE | `/api/listings/:id` | ✓ | Artikel löschen (soft) |

### Orders (Kaufprozess)
| Methode | Route | Auth | Beschreibung |
|---------|-------|------|--------------|
| POST | `/api/orders` | ✓ | Kauf starten → Stripe PaymentIntent |
| POST | `/api/orders/webhook` | — | Stripe Webhook |
| GET | `/api/orders/me/buying` | ✓ | Meine Käufe |
| GET | `/api/orders/me/selling` | ✓ | Meine Verkäufe |
| PUT | `/api/orders/:id/ship` | ✓ | Als versendet markieren |
| PUT | `/api/orders/:id/confirm` | ✓ | Empfang bestätigen → Auszahlung |

### Chat
| Methode | Route | Auth | Beschreibung |
|---------|-------|------|--------------|
| POST | `/api/chat/conversations` | ✓ | Konversation starten/finden |
| GET | `/api/chat/conversations` | ✓ | Alle Konversationen |
| GET | `/api/chat/conversations/:id/messages` | ✓ | Nachrichten laden |
| POST | `/api/chat/conversations/:id/messages` | ✓ | Nachricht senden (HTTP-Fallback) |

### Reviews (Bewertungen)
| Methode | Route | Auth | Beschreibung |
|---------|-------|------|--------------|
| POST | `/api/reviews` | ✓ | Bewertung abgeben |
| GET | `/api/reviews/user/:userId` | — | Bewertungen eines Users |

---

## Socket.io Events

### Client → Server
```js
socket.emit('join_conversation', conversationId)
socket.emit('send_message', { conversation_id, content })
socket.emit('typing', { conversation_id })
```

### Server → Client
```js
socket.on('new_message', (message) => { ... })
socket.on('user_typing', ({ user }) => { ... })
socket.on('error', ({ message }) => { ... })
```

### Auth beim Verbinden
```js
const socket = io(SERVER_URL, {
  auth: { token: 'dein-jwt-token' }
})
```

---

## Order-Status-Flow

```
pending → paid → shipped → confirmed
                         ↓
                      (Review möglich)
```

Stripe Escrow-Logik:
1. Käufer bezahlt → Geld liegt bei Stripe
2. Verkäufer versendet → Status: shipped
3. Käufer bestätigt → Auszahlung an Verkäufer (minus 8% Gebühr)

---

## Datenbankstruktur

```
users
  id, username, email, password_hash, avatar_url, bio, city,
  is_verified, avg_rating, total_sales, stripe_account_id

listings
  id, seller_id→users, title, description, price, category,
  size, brand, condition, image_urls[], status, views

orders
  id, listing_id→listings, buyer_id→users, seller_id→users,
  amount, platform_fee, seller_payout, status,
  stripe_payment_id, tracking_number, paid_at, shipped_at, confirmed_at

conversations
  id, listing_id→listings, buyer_id→users, seller_id→users, last_message_at

messages
  id, conversation_id→conversations, sender_id→users, content, is_read

reviews
  id, order_id→orders, reviewer_id→users, reviewee_id→users, rating, comment
```
