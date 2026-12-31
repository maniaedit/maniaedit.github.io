/** What osu!lazer 2026.1204.0 made of the files in lazer-cases.ts. Measured by running it; written by a script. */
export type Answer =
  | { refused: true }
  | {
      refused?: undefined;
      keys: number;
      /** column, start, end or null */
      notes: (number | null)[][];
      /** numbers of lines it could not read, from 1 */
      dropped: number[];
      preview: number;
      audio: string;
      background: string;
      /** the most common beat length */
      common: number;
      /** time, scroll speed from there on; the first one also rules what is before it */
      speeds: number[][];
      /** times of the measure lines of the play view */
      bars: number[];
    };

export const ANSWERS: Readonly<Record<string, Answer>> = {
  "x on the edge of a column": {"keys":7,"notes":[[3,1000,null],[3,1100,null],[4,1200,null],[5,1300,null],[6,1400,null],[1,1500,null],[1,1600,null],[6,1700,null],[0,1800,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "x and time as .NET reads numbers": {"keys":7,"notes":[[0,1000,null],[0,1400,null],[0,1500,null],[6,1600,null],[0,1800,null],[0,1900,null]],"dropped":[26,27,28,32,35,36,37],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "lines that begin with a space": {"keys":7,"notes":[[0,1000,null],[1,2000,null],[6,3000,null]],"dropped":[28],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1],[2000,2]],"bars":[0,1600,3200]},
  "keys 7,0": {"keys":18,"notes":[[0,1000,null],[10,2000,null],[17,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 6.5": {"keys":6,"notes":[[0,1000,null],[3,2000,null],[5,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 6.5000001": {"keys":6,"notes":[[0,1000,null],[3,2000,null],[5,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 7.4999999": {"keys":8,"notes":[[0,1000,null],[4,2000,null],[7,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 7.5": {"keys":8,"notes":[[0,1000,null],[4,2000,null],[7,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 0": {"keys":1,"notes":[[0,1000,null],[0,2000,null],[0,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 9": {"keys":9,"notes":[[0,1000,null],[5,2000,null],[8,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 10": {"keys":10,"notes":[[0,1000,null],[5,2000,null],[9,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 11": {"keys":10,"notes":[[0,1000,null],[5,2000,null],[9,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 13": {"keys":12,"notes":[[0,1000,null],[7,2000,null],[11,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 17": {"keys":16,"notes":[[0,1000,null],[9,2000,null],[15,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 19": {"keys":18,"notes":[[0,1000,null],[10,2000,null],[17,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "keys 40": {"keys":18,"notes":[[0,1000,null],[10,2000,null],[17,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "a section of an unknown name counts as General": {"keys":7,"notes":[[0,1000,null]],"dropped":[],"preview":77,"audio":"","background":"","common":400,"speeds":[[0,1]],"bars":[0,1600]},
  "a section by its number": {"keys":4,"notes":[[2,1000,null]],"dropped":[],"preview":-1,"audio":"","background":"","common":400,"speeds":[[0,1]],"bars":[0,1600]},
  "a mode out of range is not read": {"keys":7,"notes":[[0,1000,null],[6,3000,null]],"dropped":[4],"preview":-1,"audio":"","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "timing before the mode has no SV": {"keys":7,"notes":[[0,100,null],[0,4000,null]],"dropped":[],"preview":-1,"audio":"","background":"","common":400,"speeds":[[0,1],[2000,0.5]],"bars":[0,1600,3200,4800]},
  "two kinds of object in one": {"refused":true},
  "v3: 24 ms later, and long notes no shorter than that": {"keys":7,"notes":[[0,1024,null],[0,2024,2048],[0,3024,3524],[0,4024,4524]],"dropped":[],"preview":1024,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[24,1]],"bars":[24,1624,3224,4824]},
  "v4: the same": {"keys":7,"notes":[[0,2024,2048],[0,3024,3524]],"dropped":[],"preview":1024,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[24,1]],"bars":[24,1624,3224,4824]},
  "v5: no shift": {"keys":7,"notes":[[0,2000,2010]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "first line without a number": {"refused":true},
  "first line with 14.0": {"refused":true},
  "first line without the header": {"keys":7,"notes":[[0,1000,null],[6,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "names of files": {"keys":7,"notes":[[0,1000,null],[6,3000,null]],"dropped":[],"preview":-1,"audio":"\"Sub//my song.mp3\"","background":"a","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "background as a video, and one only as a sprite": {"keys":7,"notes":[[0,1000,null],[6,3000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"pic.PNG","common":400,"speeds":[[0,1]],"bars":[0,1600,3200]},
  "sliders": {"keys":7,"notes":[[1,200,700],[1,1200,1700],[5,3200,5700],[5,5200,5580.357142857143],[5,6200,6378.571428571428],[5,7200,7378.571428571428],[5,7700,7878.571428571428],[5,8200,8200]],"dropped":[37,38,39],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":500,"speeds":[[0,1],[1000,2],[3000,0.05],[5000,1],[6000,2]],"bars":[0,2000,4000,6000,6000,7000,8000,9000]},
  "sliders before the first red line": {"keys":7,"notes":[[1,200,297.22222222222223]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":250,"speeds":[[0,3.6]],"bars":[]},
  "spinners": {"keys":7,"notes":[[0,1000,1500],[1,2000,2500],[3,3000,3500],[6,4000,4500],[2,5000,5500],[3,6000,6500],[6,7000,7500],[1,8000,8500],[2,9000,9500],[3,10000,10500],[5,11000,11500],[5,12000,12500]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200,4800,6400,8000,9600,11200,12800]},
  "spinners with other settings": {"keys":7,"notes":[[0,1000,1500],[1,2000,2500],[3,3000,3500],[6,4000,4500],[1,5000,5500],[3,6000,6500],[5,7000,7500],[1,8000,8500],[2,9000,9500],[4,10000,10500],[5,11000,11500],[5,12000,12500]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200,4800,6400,8000,9600,11200,12800]},
  "spinners without ApproachRate, 4K": {"keys":4,"notes":[[0,1000,1500],[0,2000,2500],[1,3000,3500],[3,4000,4500],[0,5000,5500],[2,6000,6500],[2,7000,7500],[0,8000,8500],[1,9000,9500],[3,10000,10500],[2,11000,11500],[3,12000,12500]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200,4800,6400,8000,9600,11200,12800]},
  "spinners in 8K, some short with a finish": {"keys":8,"notes":[[0,1000,1500],[1,2000,3500],[2,4000,null],[4,5000,5100],[7,6000,null],[4,7000,7300]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1]],"bars":[0,1600,3200,4800,6400,8000]},
  "a green line that changes nothing, before the red one": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[1000,1]],"bars":[1000,2600,4200,5800,7400,9000,10600]},
  "a green line before the red one": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,0.8],[1000,1]],"bars":[1000,2600,4200,5800,7400,9000,10600]},
  "the same, but it turns kiai on": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,0.4],[1000,1]],"bars":[1000,2600,4200,5800,7400,9000,10600]},
  "lines out of order": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":500,"speeds":[[0,1],[2000,2]],"bars":[0,2000,4000,6000,8000,10000]},
  "lines out of order, the later one is not the same": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":500,"speeds":[[0,1],[2000,2],[4000,1]],"bars":[0,2000,4000,6000,8000,10000]},
  "two green lines at one time": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":500,"speeds":[[0,1],[2000,0.5]],"bars":[0,2000,4000,6000,8000,10000]},
  "green, then red, at one time": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":250,"speeds":[[0,1],[3000,1]],"bars":[0,2000,3000,4000,5000,6000,7000,8000,9000,10000]},
  "measure lines of a red line before 0, the first one left out": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[-500,1]],"bars":[2700,4300,5900,7500,9100]},
  "measure lines of red lines that leave the first one out": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":300,"speeds":[[0,0.75],[4100,1]],"bars":[1600,3200,5000,5900,6800,7700,8600,9500]},
  "no red line": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":1000,"speeds":[[0,2]],"bars":[]},
  "no line at all": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":1000,"speeds":[[0,2.2]],"bars":[]},
  "the most common beat stays within the red lines": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":476.190476190476,"speeds":[[0,1]],"bars":[0,1904.761904761904,3809.523809523808,5714.285714285712,7619.047619047616,9523.80952380952]},
  "two tempos": {"keys":7,"notes":[[0,100,null],[0,4500,null],[0,9000,null]],"dropped":[],"preview":1000,"audio":"a.mp3","background":"bg.jpg","common":400,"speeds":[[0,1],[6000,1.3333333333333333],[7000,2.6666666666666665]],"bars":[0,1600,3200,4800,6000,7200,8400,9600]},
};
