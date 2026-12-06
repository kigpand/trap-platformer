import { CanvasRenderer } from '../../../src/game/rendering/CanvasRenderer';
import { World } from '../../../src/game/world/World';
import { testLevel } from '../../unit/world/fixtures';

const time = document.querySelector<HTMLInputElement>('#time');
const output = document.querySelector('output');
if (!time || !output) throw new Error('Missing fixture controls');
// 렌더링 시각만 제어한다. 실제 Canvas API와 그리기 함수는 바꾸지 않는다.
performance.now = () => Number(time.value);
const playerX = Number(new URLSearchParams(location.search).get('playerX') ?? 65);
const spawn = { x: playerX, y: 350 };
const ground = { x: 0, y: 500, width: 2000, height: 120 };
const belt = { rect: { x: 300, y: 500, width: 200, height: 20 }, speed: -330 };
const sides = [{ ...ground, width: 300 }, { ...ground, x: 420, width: 1580 }];
const levels = {
  plain: testLevel({ spawn, solids: [ground] }),
  hidden: testLevel({ spawn, solids: [ground], hiddenConveyors: [belt] }),
  visible: testLevel({ spawn, solids: [ground], conveyors: [belt] }),
  real: testLevel({ spawn, solids: sides }),
  fake: testLevel({ spawn, solids: sides, fakePits: [{
    floor: { x: 300, y: 500, width: 120, height: 120 }, spikes: { x: 300, y: 380, width: 120, height: 80 },
  }] }),
};
const scenes = Object.entries(levels).map(([id, level]) => {
  const canvas = document.getElementById(id);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error(`Missing canvas ${id}`);
  return { world: new World(level), renderer: new CanvasRenderer(canvas) };
});
const render = () => {
  for (const { world, renderer } of scenes) renderer.render(world, { fps: 60, steps: 0 });
  output.textContent = `${performance.now()}ms`;
};
document.getElementById('render')?.addEventListener('click', render);
render();
