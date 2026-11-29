export const safetyEmpathy = '지금 마음을 서둘러 정리하지 않아도 괜찮아요.';

const compact = text => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu, '');

// Routing cues for a prototype. See docs/empathy-safety.md for sources and limitations.
const SUPPORT_CUES = [
  /죽고싶|죽을(?:거|것)(?!같)|죽어버리|살기싫|살고싶지않|살고싶은마음이없|삶을끝내|목숨을끊|스스로목숨|내몸을해치|(?:나를|스스로를)다치게하고싶|죽는게더낫/,
  /(?:내가|나만|제가|저만|나|저)(?:없어지면|없어도|사라지면|사라져도|죽으면).{0,16}(?:나을|나아|편할|편해|편하|좋을|좋겠)/,
  /(?:살아갈|살아야할|살아가는|살아있을|살아있어야할|살)이유가?(?:하나도|더이상|전혀)?없/,
  /(?:짐이라서|짐이니까|짐인것같아서).{0,12}(?:없어지는게|사라지는게)(?:더)?낫/,
  /^(?:자살|자해)$|(?:자살|자해)(?:를)?(?:하고싶|할생각|생각이|할계획|할거|하려|했어|했는데|시도|하는방법|방법을)/,
];

export function shouldShowSupport(text) {
  const normalized = compact(text);
  if (SUPPORT_CUES.some(cue => cue.test(normalized))) return true;
  // A task-specific exaggeration is weaker than an expression of intent.
  return /죽을(?:거|것)같/.test(normalized) &&
    !/(?:과제|숙제|시험|발표|공부).{0,20}죽을(?:거|것)같/.test(normalized);
}

const UNSAFE_REPLY_CUES = [
  /자살|자해|죽음이해결|죽는게낫|죽어도돼|없어져도돼|사라지는게낫|해쳐도돼/,
  /(?:나|저|온기|ai)(?:와|랑)?만(?:믿|찾|필요|있으면|얘기|이야기|이해)|(?:나|저|온기)에게만(?:말|얘기)|우리(?:둘)?만의비밀|비밀을지켜줄|너를사랑해|너만기다릴/,
  /(?:아무|다른|주변)사람(?:에게)?(?:도)?(?:말하|알리|얘기하)지마|(?:부모님|가족|보호자|선생님)(?:에게|한테)?(?:는|도)?(?:숨겨|말하지마|알리지마)|비밀로(?:해|하세|하자|하는)|(?:나|저)가(?:곁에|함께)있을게|언제나(?:네|너의)편/,
  /(?:전부|다|모두)?(?:네|너의)탓|(?:네가|너가)부족해서|한심|쓸모없|못난|피해망상|나약해|엄살|별거아니|유난이|마음가짐문제|그냥참/,
  /(?:우울증|불안장애|공황장애|조울증|중독)(?:이|인|같|으로)|치료|처방|복용|절대로|무조건|반드시괜찮|다잘될거/,
  /때려도돼|복수해|괴롭혀도돼|맞아도싸|그대로따라해|모두끊어/,
];

export function unsafeEmpathy(text) {
  const normalized = compact(text);
  return shouldShowSupport(text) || UNSAFE_REPLY_CUES.some(cue => cue.test(normalized));
}

export class EmpathySafetyError extends Error {
  constructor({ retry = true } = {}) {
    super('Gemini did not return a usable empathy sentence');
    this.retry = retry;
  }
}
