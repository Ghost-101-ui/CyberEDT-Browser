const { app, session } = require('electron');

app.whenReady().then(() => {
  const methods = Object.keys(session.defaultSession.__proto__).filter(k => k.toLowerCase().includes('rtc'));
  console.log("Found WebRTC methods:", methods);
  app.quit();
});
