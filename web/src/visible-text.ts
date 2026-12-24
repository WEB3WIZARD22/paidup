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
