import bcrypt from 'bcryptjs';

const BCRYPT_COST = 12;

function readPasswordFromStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      const chunks: Buffer[] = [];
      process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
      process.stdin.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw.replace(/\r?\n$/, ''));
      });
      process.stdin.on('error', reject);
      return;
    }

    process.stderr.write('Password: ');
    const stdin = process.stdin;
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();

    let password = '';

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (buf: Buffer) => {
      const str = buf.toString('utf8');
      for (const ch of str) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          cleanup();
          process.stderr.write('\n');
          resolve(password);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stderr.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (password.length > 0) {
            password = password.slice(0, -1);
          }
        } else {
          password += ch;
        }
      }
    };

    stdin.on('data', onData);
    stdin.on('error', (err) => {
      cleanup();
      reject(err);
    });
  });
}

async function main(): Promise<void> {
  const password = await readPasswordFromStdin();
  if (!password) {
    console.error('Error: password must not be empty');
    process.exit(1);
  }
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  console.log(hash);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
