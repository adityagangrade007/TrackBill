import app from './app.js';

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`TrackBill API running on http://localhost:${port}`));
