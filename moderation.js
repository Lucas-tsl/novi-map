// Modération automatique du chat : insultes, liens, majuscules, caractères invisibles.
// Utilisé par server.js : la page n'affiche que ce que le serveur a déjà filtré.

// Mots interdits seulement en entier (ils existent aussi à l'intérieur de mots normaux :
// « technique », « réputé », « violon », « drapeau »…).
const EXACT = ['con', 'cons', 'conne', 'connes', 'pd', 'fdp', 'ntm', 'tg', 'nique', 'niquer', 'bite', 'bites', 'cul', 'zob', 'pute', 'putes',
  'pede', 'pedes', 'viol', 'violer', 'suce', 'suceur', 'suceuse', 'sexe', 'chatte', 'triso', 'mongol', 'dick', 'rape', 'fag', 'cum', 'slut'];
// Racines interdites même à l'intérieur d'un mot (« connards », « enculé », « fucking »…).
const PART = ['connard', 'connasse', 'salope', 'salaud', 'putain', 'encul', 'enfoir', 'batard', 'pedale', 'tapette', 'gouine',
  'negro', 'negre', 'bougnoul', 'youpin', 'bicot', 'chinetoque', 'nazi', 'hitler', 'branleu', 'branlet', 'couille', 'teub',
  'merde', 'emmerd', 'niktamer', 'tamere', 'pouffiasse', 'grognasse', 'trisomique',
  'fuck', 'shit', 'bitch', 'cunt', 'pussy', 'whore', 'nigg', 'faggot', 'porn', 'xxx'];
const LEET = { 0:'o', 1:'i', 3:'e', 4:'a', 5:'s', 7:'t', 8:'b', '@':'a', $:'s', '€':'e', '!':'i', '|':'i' };
const squeeze = s => s.replace(/(.)\1+/g, '$1');
const PART_SQ = PART.map(squeeze);

function base(w) {
  return w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/^[^a-z0-9@$€]+|[^a-z0-9@$€]+$/g, '')              // ponctuation autour du mot
    .replace(/[0134578@$€!|]/g, ch => LEET[ch] || ch).replace(/[^a-z]/g, '');
}
function badWord(w) {
  const b = base(w); if (!b) return false;
  const sq = squeeze(b);
  return EXACT.includes(b) || EXACT.includes(sq) || PART_SQ.some(r => sq.includes(r));
}
// lettres séparées pour contourner le filtre : « c o n n a r d », « s.a.l.o.p.e »
function spacedEvasion(text) {
  const runs = text.match(/(?:^|\s)(?:[\p{L}0-9@$][\s._\-*]+){3,}[\p{L}0-9@$](?=$|\s)/gu) || [];
  return runs.some(r => badWord(r.replace(/[\s._\-*]+/g, '')));
}
const INVISIBLE = /[\u0000-\u001f\u007f­​-‏‪-‮⁠-⁯﻿]/g;
const LINK_SRC = String.raw`\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|fr|net|org|io|gg|xyz|ru|me|ly|co|info|biz|app|dev|link|site|shop|tk|top|tv)\b(?:\/\S*)?|discord\.gg\S*`;

function cleanMessage(raw) {
  let text = String(raw || '').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  let flagged = false;
  text = text.replace(new RegExp(LINK_SRC, 'gi'), () => { flagged = true; return '[lien masqué]'; });
  text = text.replace(/\S+/g, w => { if (w !== '[lien' && w !== 'masqué]' && badWord(w)) { flagged = true; return '★'.repeat(Math.min(5, Math.max(3, w.length))); } return w; });
  if (spacedEvasion(text)) { flagged = true; text = '★★★'; }
  const letters = text.replace(/[^\p{L}]/gu, '');              // pas de message entièrement en majuscules
  if (letters.length > 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) text = text.toLowerCase();
  text = text.replace(/(.)\1{4,}/gu, '$1$1$1');                 // « aaaaaaaa » → « aaa »
  return { text, flagged };
}
function nameAllowed(name) {
  if (new RegExp(LINK_SRC, 'i').test(name)) return false;
  return !name.split(/[\s._\-]+/).some(badWord) && !badWord(name.replace(/[\s._\-]+/g, ''));
}

module.exports = { cleanMessage, nameAllowed };
