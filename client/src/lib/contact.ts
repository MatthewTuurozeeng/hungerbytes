/** Who to ask for a new password. Shown on the login page, which anyone can see. */
export const ADMIN_EMAIL = "hungerbytes.help@gmail.com";

/** Opens the student's own mail app with the request started. */
export const passwordRequestLink = `mailto:${ADMIN_EMAIL}?subject=${encodeURIComponent(
  "HungerBytes: new password",
)}&body=${encodeURIComponent("Hello,\r\n\r\nI need a new HungerBytes password.\r\n\r\nName: \r\nStudent ID: \r\n")}`;
