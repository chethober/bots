// The message widget templates, by kind. Each lives in ./templates/<kind>.js and
// is built with page() from ./base.js. Add a kind: create its file, import it here.
//
// Limits (checked by scripts/check-widgets.js): at most 32 KB raw and 4 KB
// zlib-compressed at the maximum level, per template.
import account from './templates/account.js';

export const TEMPLATES = {
  account,
};
