const express = require('express');
const auth = require('../middleware/auth');

// ─── User Routes ───────────────────────────────────────────────
const userRouter = express.Router();
const { register, login, getProfile, updateProfile } = require('../controllers/userController');

userRouter.post('/register', register);
userRouter.post('/login', login);
userRouter.get('/:id', getProfile);
userRouter.put('/me', auth, updateProfile);

// ─── Listing Routes ────────────────────────────────────────────
const listingRouter = express.Router();
const {
  getFeed, getListing, createListing,
  updateListing, deleteListing, getUserListings
} = require('../controllers/listingController');

listingRouter.get('/', getFeed);
listingRouter.get('/user/:userId', getUserListings);
listingRouter.get('/:id', getListing);
listingRouter.post('/', auth, createListing);
listingRouter.put('/:id', auth, updateListing);
listingRouter.delete('/:id', auth, deleteListing);

// ─── Order Routes ──────────────────────────────────────────────
const orderRouter = express.Router();
const {
  createOrder, markShipped,
  confirmDelivery, getMyPurchases, getMySales
} = require('../controllers/orderController');

orderRouter.post('/', auth, createOrder);
orderRouter.get('/me/buying', auth, getMyPurchases);
orderRouter.get('/me/selling', auth, getMySales);
orderRouter.put('/:id/ship', auth, markShipped);
orderRouter.put('/:id/confirm', auth, confirmDelivery);

// ─── Chat Routes ───────────────────────────────────────────────
const chatRouter = express.Router();
const {
  getOrCreateConversation, getConversations,
  getMessages, sendMessage
} = require('../controllers/chatController');

chatRouter.post('/conversations', auth, getOrCreateConversation);
chatRouter.get('/conversations', auth, getConversations);
chatRouter.get('/conversations/:id/messages', auth, getMessages);
chatRouter.post('/conversations/:id/messages', auth, sendMessage);

// ─── Review Routes ─────────────────────────────────────────────
const reviewRouter = express.Router();
const { createReview, getUserReviews } = require('../controllers/reviewController');

reviewRouter.post('/', auth, createReview);
reviewRouter.get('/user/:userId', getUserReviews);

module.exports = { userRouter, listingRouter, orderRouter, chatRouter, reviewRouter };
