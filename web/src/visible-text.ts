/**
 * What a person can see of some text. Characters such as the zero-width space look like nothing, but `trim` keeps them.
 * Only use this to check text. Never save the result, because some languages and emoji need these characters.
 */
export const visibleText = (text: string) =>
  text
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cc}\u2800\uFFF9-\uFFFB]/gu, (character) =>
      /\s/.test(character) ? ' ' : '',
    )
    .trim();

/**
 * Whether text hides something inside words that look normal: many invisible characters in a row can spell a message, and
 * others make a person read the words in another order. One or two in a row are fine, because emoji are made with them.
 */
export const hidesSomething = (text: string) =>
  /[\u202A-\u202E\u2066-\u2069]|(?:[\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]|(?!\s)\p{Cc}){3,}/u.test(text);
