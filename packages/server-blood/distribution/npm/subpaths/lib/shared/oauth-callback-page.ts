import { binding } from '../../native.js';

const render = binding<(title: string, message: string, html: string, css: string) => string>('account.oauthPage');
export function renderOauthCallbackPage({ title, message, trustedHtml = '', trustedCss = '' }: {
  title: string; message: unknown; trustedHtml?: string; trustedCss?: string;
}) {
  return render(String(title), String(message), String(trustedHtml), String(trustedCss));
}
