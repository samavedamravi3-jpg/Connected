/** Invitation text. The link is whatever install/signup page the founders publish (EXPO_PUBLIC_INVITE_URL); we never invent one. */
export const PRODUCT_LINE = 'Meet people nearby who can help you take your next step.';

export function inviteMessage(installUrl: string | undefined = process.env.EXPO_PUBLIC_INVITE_URL): string {
  const url = installUrl && /^https:\/\/\S+$/.test(installUrl) ? installUrl : null;
  return url
    ? `Join me on Connected. ${PRODUCT_LINE}\nGet the app: ${url}\nYou create your own account and verify your own ID; 18+ only.`
    : `Join me on Connected. ${PRODUCT_LINE}\nAsk me for the install link. You create your own account and verify your own ID; 18+ only.`;
}
