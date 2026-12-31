/** Every word on the screens. Mapper terms stay English. */
import type { OsuDoc } from '../core/osu';
import type { ZipErrorCode } from '../core/zip';

export const TEXT = {
  open: '파일 열기',
  demo: '연습곡',
  resume: '이어서',
  opening: '여는 중…',
  back: '목록',
  report: '기록',
  close: '닫기',
  copy: '복사',
  copyTried: '복사 시도함',
  export: '내보내기',
  undo: 'UNDO',
  redo: 'REDO',
  play: 'PLAY',
  loading: '여는 중',
  noSound: '소리 없음',
  tick: 'TICK',
  speed: 'SPEED',
  offset: 'OFFSET',
  /** the delay the phone itself reports, on the OFFSET slider */
  latency: '지연',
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
  /** what lazer does with the file */
  replaces: 'lazer에 있던 같은 곡은 이 파일로 교체됨',
  another: 'lazer에 새 곡으로 추가됨. 있던 곡은 그대로',
  clash: 'lazer에서 안 열림: 같은 이름의 파일',
  noAudio: '소리 파일 없음',
  repaired: '깨진 파일 이름 복구',
  nested: '하위 폴더. lazer가 무시함',
  buildFailed: '파일을 만들지 못함',
  unchanged: '바뀐 난이도 없음',
  changed: '바뀐 난이도',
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
  'not-7k': '7K 아님',
  'fractional-time': '소수 시각',
  'old-version': '옛 형식',
  encoding: 'UTF-16',
  rewrite: '원본 그대로 못 씀',
};
