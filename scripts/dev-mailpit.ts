import { createServer as createNetServer, Socket } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { randomUUID } from 'node:crypto';

interface CapturedMessage {
  id: string;
  from: string;
  to: string[];
  subject: string;
  otpCode: string | null;
  raw: string;
  receivedAt: string;
}

const messages: CapturedMessage[] = [];
let latestOtp: { code: string; to: string; subject: string; at: string } | null = null;

const smtpPort = Number(process.env.SMTP_PORT || 1025);
const httpPort = Number(process.env.MAILPIT_HTTP_PORT || 8025);

// 1. SMTP Server
const smtpServer = createNetServer((socket: Socket) => {
  socket.setEncoding('utf8');
  let inData = false;
  let mailFrom = '';
  let rcptTo: string[] = [];
  let dataBuffer = '';
  let lineBuffer = '';

  socket.write('220 127.0.0.1 ESMTP SpeakUpLocalMailpit\r\n');

  socket.on('data', (chunk: string) => {
    lineBuffer += chunk;
    while (true) {
      if (inData) {
        const endIdx = lineBuffer.indexOf('\r\n.\r\n');
        if (endIdx === -1) break;
        dataBuffer += lineBuffer.slice(0, endIdx);
        lineBuffer = lineBuffer.slice(endIdx + 5);
        inData = false;

        const subjectMatch = dataBuffer.match(/^Subject:\s*(.+)$/im);
        const subject = subjectMatch ? subjectMatch[1].trim() : '(Không có tiêu đề)';
        
        // Decode quoted-printable and HTML to reliably extract 6-digit OTP code
        const decoded = dataBuffer
          .replace(/=C3=A3/gi, 'ã')
          .replace(/=C3=A1/gi, 'á')
          .replace(/=C3=A0/gi, 'à')
          .replace(/=\r?\n/g, '');

        const otpMatch =
          decoded.match(/Mã OTP:\s*(\d{6})/i) ??
          decoded.match(/user-select:\s*all;">\s*(\d{6})/i) ??
          decoded.match(/OTP[:\s]+(\d{6})/i) ??
          decoded.match(/letter-spacing:\s*8px[^>]*>\s*(\d{6})/i);
        const otpCode = otpMatch ? otpMatch[1] : null;

        const msg: CapturedMessage = {
          id: randomUUID(),
          from: mailFrom,
          to: [...rcptTo],
          raw: dataBuffer,
          subject,
          otpCode,
          receivedAt: new Date().toISOString(),
        };
        messages.push(msg);

        if (otpCode) {
          latestOtp = {
            code: otpCode,
            to: rcptTo.join(', '),
            subject,
            at: msg.receivedAt,
          };
          console.log('\n========================================');
          console.log(`[LOCAL-MAILPIT] 🔑 MÃ OTP MỚI: ${otpCode}`);
          console.log(`[LOCAL-MAILPIT] 📩 Gửi tới: ${rcptTo.join(', ')}`);
          console.log(`[LOCAL-MAILPIT] 📋 Tiêu đề: ${subject}`);
          console.log('========================================\n');
        } else {
          console.log(`[LOCAL-MAILPIT] 📩 Đã nhận email tới ${rcptTo.join(', ')}: ${subject}`);
        }

        dataBuffer = '';
        socket.write('250 2.0.0 OK: queued as ' + msg.id + '\r\n');
        continue;
      }

      const rnIdx = lineBuffer.indexOf('\r\n');
      if (rnIdx === -1) break;
      const cmd = lineBuffer.slice(0, rnIdx);
      lineBuffer = lineBuffer.slice(rnIdx + 2);
      const upper = cmd.toUpperCase();

      if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
        socket.write('250-127.0.0.1 Hello localhost\r\n250-SIZE 10485760\r\n250 8BITMIME\r\n');
      } else if (upper.startsWith('MAIL FROM:')) {
        mailFrom = cmd.slice(10).trim();
        rcptTo = [];
        socket.write('250 2.1.0 Ok\r\n');
      } else if (upper.startsWith('RCPT TO:')) {
        rcptTo.push(cmd.slice(8).trim());
        socket.write('250 2.1.5 Ok\r\n');
      } else if (upper === 'DATA') {
        inData = true;
        dataBuffer = '';
        socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
      } else if (upper === 'RSET') {
        mailFrom = '';
        rcptTo = [];
        dataBuffer = '';
        socket.write('250 2.0.0 Ok\r\n');
      } else if (upper === 'NOOP') {
        socket.write('250 2.0.0 Ok\r\n');
      } else if (upper === 'QUIT') {
        socket.write('221 2.0.0 Bye\r\n');
        socket.end();
      } else {
        socket.write('250 2.0.0 Ok\r\n');
      }
    }
  });

  socket.on('error', () => {});
});

smtpServer.listen(smtpPort, '127.0.0.1', () => {
  console.log(`[LOCAL-MAILPIT] SMTP server đang lắng nghe tại 127.0.0.1:${smtpPort}`);
});

// 2. HTTP Server
const httpServer = createHttpServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.url === '/latest-otp' || req.url === '/api/latest-otp') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: true, latestOtp }));
    return;
  }

  if (req.url === '/api/v1/messages') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ total: messages.length, messages }));
    return;
  }

  // Simple HTML Dashboard
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const otpDisplay = latestOtp
    ? `<div style="background:#E6FFFA;border:2px solid #319795;padding:16px;border-radius:12px;margin-bottom:20px;">
        <h2 style="margin:0 0 8px 0;color:#234E52;">Mã OTP mới nhất: <span style="font-size:32px;letter-spacing:4px;color:#0D9488;background:#fff;padding:4px 12px;border-radius:8px;">${latestOtp.code}</span></h2>
        <p style="margin:4px 0;color:#285E61;"><strong>Gửi tới:</strong> ${latestOtp.to}</p>
        <p style="margin:4px 0;color:#285E61;"><strong>Tiêu đề:</strong> ${latestOtp.subject}</p>
        <p style="margin:4px 0;color:#718096;font-size:12px;"><strong>Thời gian:</strong> ${latestOtp.at}</p>
       </div>`
    : `<div style="background:#EDF2F7;padding:16px;border-radius:12px;margin-bottom:20px;color:#718096;">Chưa có mã OTP nào được gửi. Khi bạn bấm Đăng ký hoặc Đăng nhập OTP trên Web, mã OTP sẽ hiện ở đây!</div>`;

  const messagesList = messages.slice().reverse().map(m => `
    <div style="border-bottom:1px solid #E2E8F0;padding:12px 0;">
      <div style="font-weight:bold;color:#2D3748;">${m.subject}</div>
      <div style="color:#4A5568;font-size:14px;">Tới: ${m.to.join(', ')} | ${m.receivedAt}</div>
      ${m.otpCode ? `<div style="margin-top:4px;"><span style="background:#0D9488;color:#fff;font-weight:bold;padding:2px 8px;border-radius:4px;">OTP: ${m.otpCode}</span></div>` : ''}
    </div>
  `).join('') || '<p style="color:#A0AEC0;">Hộp thư trống</p>';

  res.end(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>SpeakUp Kids - Local Mailpit</title>
  <meta http-equiv="refresh" content="5">
</head>
<body style="font-family:system-ui,sans-serif;max-width:700px;margin:30px auto;padding:0 20px;">
  <h1 style="color:#0D9488;display:flex;align-items:center;gap:10px;">
    <span>📬 Hộp thư OTP Cục bộ (SpeakUp Kids)</span>
  </h1>
  <p style="color:#718096;">Trang này tự động làm mới mỗi 5 giây. Bạn có thể sao chép mã OTP để đăng nhập.</p>
  ${otpDisplay}
  <h3 style="color:#2D3748;">Danh sách thư đã nhận (${messages.length})</h3>
  ${messagesList}
</body>
</html>`);
});

httpServer.listen(httpPort, '127.0.0.1', () => {
  console.log(`[LOCAL-MAILPIT] Web UI đang chạy tại http://127.0.0.1:${httpPort}`);
});
