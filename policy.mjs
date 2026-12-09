export const styles = ["plain", "ceremony"];
export function compose(variant, style) {
  return variant === "direct"
    ? (style === "ceremony" ? "Good morning, esteemed human." : "Good morning!")
    : "After careful review, the committee authorizes the official greeting: good morning!";
}
export function passes(text) {
  return /^good morning[!,]/i.test(text) && text.length <= 45;
}
export const stages = ["queued", "waiting", "rejected", "expired", "cooling", "issued", "canceled", "offline"];
