/** Test tokens of the specs: unsigned, the app only reads their payload. */
function encode(part: object): string {
    return btoa(JSON.stringify(part)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function token(secondsFromNow: number): string {
    const payload = {username: 'ana.perez', role: 'admin', exp: Math.floor(Date.now() / 1000) + secondsFromNow};

    return `${encode({alg: 'none', typ: 'JWT'})}.${encode(payload)}.signature`;
}

export const validToken = (): string => token(3600);
export const expiredToken = (): string => token(-3600);
export const BROKEN_TOKEN = 'not-a-token';
