import path from 'node:path';

const directory = process.env.ARWENN_FFMPEG_DIR;
if (directory && !path.isAbsolute(directory)) {
  throw Error('ARWENN_FFMPEG_DIR mora biti absolutna pot.');
}

function mediaTool(name) {
  return directory ? path.join(directory, process.platform === 'win32' ? name + '.exe' : name) : name;
}

export const ffmpeg = mediaTool('ffmpeg');
export const ffprobe = mediaTool('ffprobe');
