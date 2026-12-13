import { soundEngine } from '../utils/soundEngine'

export const sound = {
  isMuted: () => soundEngine.isMuted(),
  setMuted: (v: boolean) => soundEngine.setMuted(v),
  getVolume: () => soundEngine.getVolume(),
  setVolume: (v: number) => soundEngine.setVolume(v),
  playClick: () => soundEngine.play('click'),
  playExpand: () => soundEngine.play('branchOpen'),
  playClose: () => soundEngine.play('branchClose'),
  playSuccess: () => soundEngine.play('success'),
  playNotify: () => soundEngine.play('notify'),
  playError: () => soundEngine.play('error'),
  play: soundEngine.play.bind(soundEngine),
}
