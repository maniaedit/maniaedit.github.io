/** Every word on the screens. Mapper terms stay English. */
import type { OsuDoc } from '../core/osu';
import type { ZipErrorCode } from '../core/zip';
import type { Change, Problem } from '../app/settings';

export const TEXT = {
  open: '파일 열기',
  demo: '연습곡',
  resume: '이어서',
  opening: '여는 중…',
  /** names of the arrows back: to the list, and from there */
  back: '목록',
  leave: '뒤로',
  report: '기록',
  close: '닫기',
  copy: '복사',
  copyTried: '복사 시도함',
  export: '내보내기',
  undo: 'UNDO',
  redo: 'REDO',
  select: 'SELECT',
  /** in the place of the snaps while SELECT is on */
  tools: { copy: 'COPY', paste: 'PASTE', del: 'DEL', flip: 'FLIP' },
  play: 'PLAY',
  loading: '여는 중',
  noSound: '소리 없음',
  tick: 'TICK',
  speed: 'SPEED',
  /** read out only: the buttons show - 0.75x + */
  rate: '배속',
  /** PLAY with or without SV */
  sv: 'SV',
  // --- the sound panel ---
  sound: '소리',
  master: 'Master',
  music: 'Music',
  effect: 'Effect',
  /** how long the picture stands still at the start of PLAY, for the delay of earphones */
  wait: '시작 대기',
  /** while the picture waits */
  waiting: '대기',
  stopHere: '여기서 멈춤',
  stopBack: '시작 위치로',
  viewOnly: '보기 전용',
  notKept: '이 화면을 닫으면 사라짐',
  notes: 'notes',
  /** before the number of a measure */
  measure: 'M',
  uneditable: '편집 못 하는 줄',
  save: '저장',
  saveZip: '.zip으로 저장',
  share: '공유로 보내기',
  preparing: '준비 중…',
  saving: '저장 중…',
  saved: '내보냄',
  declined: '취소됨',
  notSaved: '저장 안 됨',
  notPossible: '이 화면에서는 저장할 수 없음',
  /** the browser never says how a download ends */
  started: '저장 시작함',
  zipOnly: '이 화면은 .osz 저장을 막음. .zip은 osu!에서 안 열림. 저장한 뒤 이름 끝의 .zip 지우기',
  savedZip: '내보냄. 이름 끝의 .zip을 지워야 osu!에서 열림',
  clash: 'lazer에서 안 열림: 같은 이름의 파일',
  /** before a changed file in a folder of the set */
  ignored: 'lazer가 무시함:',
  noAudio: '소리 파일 없음',
  /** its new name belongs to another file */
  noStoryboard: '스토리보드가 바뀜: 같은 이름의 .osb',
  buildFailed: '파일을 만들지 못함',
  unchanged: '바뀐 것 없음',
  // --- settings and new difficulties ---
  setup: '난이도 설정',
  info: '곡 정보',
  make: '새 난이도',
  makeNow: '만들기',
  blank: '빈 채보',
  source: '원본',
  openChart: '열기',
  remove: '삭제',
  cancel: '취소',
  /** a difficulty made here */
  isNew: '새',
  /** the difficulties of the file disagree on a value */
  mixed: '난이도마다 다름',
  /** files of the set that the song info cannot be written into */
  leftAlone: '곡 정보를 못 바꾸는 파일',
  /** fills in the time where a chart was last left in EDIT */
  place: 'EDIT 위치',
  none: '없음',
  toFile: '파일 값으로',
  again: '바꾼 값으로',
} as const;

export const OPEN_ERROR: Record<ZipErrorCode | 'no-charts' | 'unreadable', string> = {
  'not-zip': '.osz 파일이 아님',
  corrupt: '파일이 깨져 있음',
  zip64: '열 수 없는 압축 형식 (ZIP64)',
  encrypted: '암호가 걸린 파일',
  'multi-disk': '나뉜 압축 파일의 한 조각임',
  'bad-path': '파일 안의 이름이 잘못되어 열지 않음',
  'too-big': '너무 큰 파일',
  bomb: '풀면 지나치게 커지는 파일이라 열지 않음',
  method: '열 수 없는 압축 방식',
  'bad-data': '내용이 깨져 있음',
  'no-charts': '파일 안에 난이도가 없음',
  unreadable: '파일을 읽지 못함',
};

type Reason = OsuDoc['readOnly'][number];
export const READ_ONLY: Record<Reason, string> = {
  refused: 'lazer에서 안 열림',
  'not-mania': '다른 모드',
  'key-count': '4K~10K 아님',
  'fractional-time': '소수 시각',
  'old-version': '옛 형식',
  encoding: 'UTF-16',
  rewrite: '원본 그대로 못 씀',
};

/** As in lazer's editor. */
export const FIELD: Record<Change['field'], string> = {
  name: 'Difficulty Name',
  hp: 'HP',
  od: 'OD',
  keys: 'Keys',
  artist: 'Romanised Artist',
  artistUnicode: 'Artist',
  title: 'Romanised Title',
  titleUnicode: 'Title',
  creator: 'Creator',
  source: 'Source',
  tags: 'Tags',
  preview: 'Preview',
};

export const PROBLEM: Record<Problem | 'not-a-time', string> = {
  empty: '이름 없음',
  taken: '이미 있는 이름',
  'not-romanised': 'ASCII만',
  range: '범위 밖',
  'too-long': '너무 김',
  'not-a-time': '시각 아님',
};
