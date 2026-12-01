// Category definitions + keyword classifier.
// kind: 'expense' counts as spending, 'income' as money in,
// 'saving' counts as money set aside (SIPs, stocks), 'transfer' is ignored in totals.
(function (root) {
  const CATEGORIES = [
    { id: 'groceries', name: 'Groceries & Essentials', icon: '🛒', color: '#3f8f5b', kind: 'expense',
      kw: ['bigbasket', 'big basket', 'blinkit', 'zepto', 'instamart', 'swiggy instamart', 'dmart', 'd mart', 'more supermarket', 'ratnadeep', "nature's basket", 'natures basket', 'grocery', 'groceries', 'vegetables', 'veggies', 'vegetable', 'fruits', 'fruit', 'milk', 'dairy', 'nandini', 'eggs', 'bread', 'rice', 'atta', 'dal', 'kirana', 'supermarket', 'reliance fresh', 'reliance smart', 'spencers', "spencer's", 'star bazaar', 'jiomart', 'country delight', 'milkbasket', 'provisions', 'provision store', 'hypermarket', 'fresh to home', 'freshtohome', 'licious', 'meat', 'chicken shop', 'fish market', 'water can', 'bisleri'] },
    { id: 'dining', name: 'Dining & Food Delivery', icon: '🍜', color: '#e0703a', kind: 'expense',
      kw: ['swiggy', 'zomato', 'uber eats', 'eatsure', 'restaurant', 'restaurants', 'cafe', 'café', 'coffee', 'starbucks', 'third wave', 'blue tokai', 'chai', 'tea', 'lunch', 'dinner', 'breakfast', 'brunch', 'snacks', 'snack', 'food', 'dominos', "domino's", 'pizza', 'pizza hut', 'mcdonalds', "mcdonald's", 'kfc', 'burger', 'burger king', 'subway', 'biryani', 'meghana', 'empire', 'truffles', 'bar', 'pub', 'beer', 'drinks', 'brewery', 'toit', 'dessert', 'ice cream', 'bakery', 'cake', 'juice', 'eatfit', 'box8', 'faasos', 'behrouz', 'chaayos', 'dosa', 'idli', 'darshini', 'canteen', 'mess', 'tiffin', 'takeaway', 'take away', 'dine', 'dining', 'cafeteria', 'momos', 'shawarma', 'rolls', 'thali'] },
    { id: 'transport', name: 'Transport & Fuel', icon: '🛺', color: '#2f7fb5', kind: 'expense',
      kw: ['uber', 'ola', 'rapido', 'auto', 'rickshaw', 'cab', 'taxi', 'metro', 'namma metro', 'bmrcl', 'bus', 'bmtc', 'petrol', 'fuel', 'diesel', 'cng', 'indian oil', 'iocl', 'bharat petroleum', 'bpcl', 'hpcl', 'hp petrol', 'shell', 'parking', 'toll', 'fastag', 'bike service', 'car service', 'car wash', 'ev charging', 'yulu', 'bounce', 'blusmart', 'namma yatri', 'commute', 'tyre', 'puncture'] },
    { id: 'travel', name: 'Travel & Stays', icon: '✈️', color: '#4e6fd8', kind: 'expense',
      kw: ['flight', 'flights', 'indigo', 'air india', 'vistara', 'akasa', 'spicejet', 'makemytrip', 'make my trip', 'mmt', 'goibibo', 'cleartrip', 'ixigo', 'easemytrip', 'irctc', 'train', 'train ticket', 'redbus', 'hotel', 'airbnb', 'oyo', 'booking.com', 'agoda', 'resort', 'homestay', 'hostel', 'zostel', 'trip', 'vacation', 'holiday', 'visa', 'forex', 'airport', 'luggage'] },
    { id: 'housing', name: 'Rent & Housing', icon: '🏠', color: '#8a5a44', kind: 'expense',
      kw: ['rent', 'house rent', 'flat rent', 'maintenance', 'society', 'society maintenance', 'nobroker', 'brokerage', 'landlord', 'pg', 'pg rent', 'security deposit', 'nestaway'] },
    { id: 'utilities', name: 'Bills & Utilities', icon: '💡', color: '#c9a227', kind: 'expense',
      kw: ['electricity', 'electricity bill', 'bescom', 'power bill', 'water bill', 'bwssb', 'gas bill', 'gas cylinder', 'cylinder', 'indane', 'hp gas', 'bharat gas', 'piped gas', 'internet', 'wifi', 'wi-fi', 'broadband', 'act fibernet', 'act broadband', 'airtel', 'jio', 'jio fiber', 'vodafone', 'vi recharge', 'recharge', 'mobile recharge', 'postpaid', 'prepaid', 'phone bill', 'mobile bill', 'dth', 'tata play', 'sun direct', 'bill payment'] },
    { id: 'subscriptions', name: 'Subscriptions', icon: '🔁', color: '#8e44ad', kind: 'expense',
      kw: ['netflix', 'spotify', 'amazon prime', 'prime video', 'hotstar', 'jiohotstar', 'jiocinema', 'disney', 'youtube premium', 'youtube', 'apple music', 'apple tv', 'apple.com', 'itunes', 'icloud', 'google one', 'google storage', 'google play', 'chatgpt', 'openai', 'claude', 'anthropic', 'notion', 'linkedin premium', 'audible', 'kindle unlimited', 'zee5', 'sonyliv', 'sony liv', 'tradingview', 'canva', 'adobe', 'microsoft 365', 'office 365', 'dropbox', 'github', 'subscription', 'renewal', 'membership fee', 'times prime', 'swiggy one', 'zomato gold', 'cred mint'] },
    { id: 'shopping', name: 'Shopping', icon: '🛍️', color: '#d94f7a', kind: 'expense',
      kw: ['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'croma', 'reliance digital', 'vijay sales', 'ikea', 'clothes', 'clothing', 'shoes', 'sneakers', 'shirt', 'tshirt', 't-shirt', 'jeans', 'trousers', 'jacket', 'dress', 'mall', 'electronics', 'gadget', 'headphones', 'earphones', 'charger', 'phone case', 'laptop', 'lifestyle', 'zara', 'h&m', 'uniqlo', 'westside', 'pantaloons', 'max fashion', 'tata cliq', 'shoppers stop', 'nike', 'adidas', 'puma', 'smartwatch', 'wrist watch', 'backpack', 'shopping', 'apple store'] },
    { id: 'sports', name: 'Sports & Fitness', icon: '🏸', color: '#16a085', kind: 'expense',
      kw: ['gym', 'cult', 'cultfit', 'cult.fit', 'cult fit', 'fitness', 'yoga', 'pilates', 'crossfit', 'cricket', 'football', 'futsal', 'badminton', 'tennis', 'table tennis', 'squash', 'swimming', 'pool', 'turf', 'playo', 'hudle', 'decathlon', 'coaching', 'marathon', 'run', 'cycling', 'cycle', 'protein', 'whey', 'supplements', 'creatine', 'sports', 'padel', 'pickleball', 'golf', 'trek', 'trekking', 'hiking', 'basketball', 'volleyball', 'boxing', 'martial arts', 'shuttle', 'shuttles', 'racket', 'racquet', 'jersey', 'court booking'] },
    { id: 'entertainment', name: 'Recreation & Entertainment', icon: '🎬', color: '#e74c3c', kind: 'expense',
      kw: ['movie', 'movies', 'film', 'pvr', 'inox', 'cinepolis', 'bookmyshow', 'book my show', 'district', 'concert', 'gig', 'show', 'event', 'comedy', 'standup', 'stand up', 'gaming', 'game', 'games', 'steam', 'playstation', 'psn', 'xbox', 'bowling', 'smaaash', 'timezone', 'amusement', 'wonderla', 'museum', 'zoo', 'outing', 'party', 'club', 'nightclub', 'karaoke', 'escape room', 'go karting', 'karting', 'paintball', 'arcade', 'festival', 'tickets'] },
    { id: 'health', name: 'Health & Medical', icon: '💊', color: '#27ae60', kind: 'expense',
      kw: ['pharmacy', 'chemist', 'medical store', 'medicine', 'medicines', 'tablets', 'apollo', 'apollo pharmacy', 'medplus', '1mg', 'tata 1mg', 'pharmeasy', 'netmeds', 'doctor', 'hospital', 'clinic', 'consultation', 'dentist', 'dental', 'lab test', 'blood test', 'diagnostic', 'diagnostics', 'practo', 'physio', 'physiotherapy', 'eye test', 'spectacles', 'glasses', 'contact lenses', 'lenskart', 'scan', 'x-ray', 'checkup', 'health check'] },
    { id: 'personal', name: 'Personal Care', icon: '💈', color: '#b9770e', kind: 'expense',
      kw: ['salon', 'haircut', 'hair cut', 'barber', 'spa', 'massage', 'grooming', 'skincare', 'skin care', 'nykaa', 'cosmetics', 'toiletries', 'shampoo', 'perfume', 'deodorant', 'laundry', 'dry clean', 'dry cleaning', 'ironing', 'beard trim', 'manicure', 'pedicure', 'facial'] },
    { id: 'home', name: 'Home & Household', icon: '🧹', color: '#7f8c8d', kind: 'expense',
      kw: ['maid', 'cook', 'house help', 'househelp', 'cleaning', 'urban company', 'urbanclap', 'repair', 'repairs', 'plumber', 'electrician', 'carpenter', 'furniture', 'pepperfry', 'urban ladder', 'wakefit', 'appliance', 'utensils', 'household', 'detergent', 'cleaning supplies', 'home decor', 'decor', 'plants', 'pest control', 'ac service', 'mattress', 'bedsheet', 'curtains', 'hardware store'] },
    { id: 'education', name: 'Education & Learning', icon: '📚', color: '#2c3e50', kind: 'expense',
      kw: ['course', 'courses', 'udemy', 'coursera', 'unacademy', 'byjus', 'upgrad', 'books', 'book', 'kindle', 'tuition', 'class', 'classes', 'exam', 'exam fee', 'certification', 'workshop', 'college fee', 'school fee', 'fees', 'stationery', 'masterclass', 'skillshare', 'seminar', 'bootcamp'] },
    { id: 'gifts', name: 'Gifts & Donations', icon: '🎁', color: '#c0392b', kind: 'expense',
      kw: ['gift', 'gifts', 'present', 'birthday gift', 'wedding gift', 'donation', 'donate', 'charity', 'ngo', 'ferns n petals', 'fnp', 'igp', 'flowers', 'bouquet', 'offering', 'contribution'] },
    { id: 'family', name: 'Family & Friends', icon: '👪', color: '#a569bd', kind: 'expense',
      kw: ['mom', 'mum', 'mother', 'dad', 'father', 'parents', 'family', 'sister', 'brother', 'pocket money', 'splitwise', 'split', 'settle up', 'lent', 'loan to'] },
    { id: 'emi', name: 'EMIs & Loans', icon: '🏦', color: '#34495e', kind: 'expense',
      kw: ['emi', 'loan emi', 'home loan', 'car loan', 'personal loan', 'education loan', 'bajaj finance', 'bajaj finserv', 'loan repayment', 'no cost emi', 'nach'] },
    { id: 'insurance', name: 'Insurance', icon: '🛡️', color: '#5d6d7e', kind: 'expense',
      kw: ['insurance', 'premium', 'lic', 'policybazaar', 'acko', 'digit insurance', 'hdfc ergo', 'star health', 'niva bupa', 'care health', 'term plan', 'icici lombard', 'tata aig'] },
    { id: 'fees', name: 'Fees, Charges & Taxes', icon: '🧾', color: '#95a5a6', kind: 'expense',
      kw: ['bank charges', 'charges', 'charge', 'penalty', 'late fee', 'annual fee', 'joining fee', 'gst', 'tax', 'income tax', 'tds', 'atm fee', 'convenience fee', 'processing fee', 'service charge', 'sms charges', 'debit card fee', 'challan', 'fine', 'stamp duty'] },
    { id: 'cash', name: 'Cash Withdrawal', icon: '💵', color: '#6e8b3d', kind: 'expense',
      kw: ['atm', 'cash withdrawal', 'atm withdrawal', 'nwd', 'atw', 'cash wdl', 'withdrawn cash', 'withdrew cash'] },
    { id: 'other', name: 'Other', icon: '📦', color: '#a0a0a0', kind: 'expense', kw: [] },
    { id: 'investments', name: 'Investments & Savings', icon: '📈', color: '#1e8449', kind: 'saving',
      kw: ['sip', 'mutual fund', 'mutual funds', 'mf', 'zerodha', 'groww', 'upstox', 'kuvera', 'coin by zerodha', 'smallcase', 'stocks', 'shares', 'equity', 'ppf', 'nps', 'fixed deposit', 'fd', 'recurring deposit', 'rd', 'gold', 'sgb', 'digital gold', 'crypto', 'bitcoin', 'invest', 'investment', 'investments', 'indmoney', 'etf', 'bonds', 'iccl', 'nse clearing', 'bse'] },
    { id: 'income', name: 'Income', icon: '💰', color: '#0e8a5f', kind: 'income',
      kw: ['salary', 'sal', 'payroll', 'refund', 'cashback', 'cash back', 'interest', 'int.pd', 'int pd', 'dividend', 'reimbursement', 'reimbursed', 'bonus', 'incentive', 'stipend', 'freelance', 'payout', 'received', 'credited', 'income', 'reversal'] },
    { id: 'transfer', name: 'Transfers (ignored)', icon: '🔄', color: '#bdc3c7', kind: 'transfer',
      kw: ['self transfer', 'own account', 'credit card payment', 'card payment', 'cc payment', 'cred club', 'cred', 'bill desk cc', 'to self', 'sweep', 'auto sweep', 'fd sweep'] },
  ];

  const byId = {};
  CATEGORIES.forEach(c => { byId[c.id] = c; });

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // Pre-compile keyword regexes (word-boundary on both sides).
  const compiled = [];
  CATEGORIES.forEach(c => {
    c.kw.forEach(k => {
      compiled.push({ cat: c.id, len: k.length, re: new RegExp('(^|[^a-z0-9])' + escapeRe(k.toLowerCase()) + '(?=$|[^a-z0-9])', 'i') });
    });
  });

  /**
   * Classify a free-text description.
   * @param {string} text
   * @param {object} opts { dir: 'out'|'in', rules: [{match, category}], extraCats: [] }
   * @returns {string} category id
   */
  function classify(text, opts) {
    opts = opts || {};
    const t = ' ' + String(text || '').toLowerCase() + ' ';
    const dir = opts.dir || 'out';
    // 1. User-learned rules win (longest match first)
    const rules = (opts.rules || []).slice().sort((a, b) => b.match.length - a.match.length);
    for (const r of rules) {
      if (r.match && t.includes(r.match.toLowerCase())) return r.category;
    }
    // 2. Built-in keywords, longest match wins
    let best = null;
    for (const k of compiled) {
      const kind = byId[k.cat].kind;
      if (dir === 'out' && kind === 'income') continue;
      if (dir === 'in' && !(kind === 'income' || kind === 'transfer' || k.cat === 'investments')) continue;
      if (k.re.test(t) && (!best || k.len > best.len)) best = k;
    }
    if (best) return best.cat;
    return dir === 'in' ? 'income' : 'other';
  }

  const api = { CATEGORIES, byId, classify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cats = api;
})(typeof window !== 'undefined' ? window : globalThis);
