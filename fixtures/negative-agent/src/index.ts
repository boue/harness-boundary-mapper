export function helper(): string {
  return "unused exported helper";
}

export function login(user: string): string {
  return user;
}

const payload = JSON.parse("{\"ok\":true}");
const constructed = "https://example.com/" + payload.ok;

if (payload.ok) {
  helper();
}

login("agent");

// fetch("https://example.com/from-comment")
void constructed;
