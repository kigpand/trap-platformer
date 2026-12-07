import { CanvasRenderer } from '../../../src/game/rendering/CanvasRenderer';
import { World } from '../../../src/game/world/World';
import { dt, idle, right, runUntil, testLevel } from '../../unit/world/fixtures';

// 브라우저에서 실제 World와 CanvasRenderer를 연결하는 작은 렌더링 시험.
// 원인을 직접 대입하지 않고 입력으로 사망시킨다. 화면 밖 시험만 안전한 바닥으로 위치를 옮긴다.
const flat = { x: 0, y: 500, width: 2000, height: 120 };
const geometry = new URLSearchParams(location.search).has('geometry');
// 영역 검사에서는 네 변이 모두 화면 안에 오도록 셔터 윗면과 구덩이 바닥 두께만 조정한다.
const doorTop = geometry ? 20 : 0;
const levels = {
  shutterDoor: testLevel({ solids: [flat], shutterDoors: [{
    door: { x: 600, y: doorTop, width: 40, height: 420 - doorTop },
    trigger: { x: 576, y: 300, width: 14, height: 200 }, floorY: 500,
  }] }),
  drawbridge: testLevel({
    solids: [{ ...flat, width: 260 }, { ...flat, x: 500, width: 1500 }],
    drawbridges: [{ bridge: { x: 260, y: 500, width: 240, height: 20 }, trigger: { x: 180, y: 300, width: 20, height: 200 } }],
  }),
  hiddenConveyor: testLevel({
    solids: [{ ...flat, width: 300 }, { ...flat, x: 400, width: 1600 }],
    hiddenConveyors: [{ rect: { x: 400, y: 500, width: 200, height: 20 }, speed: -330 }],
  }),
  fakePit: testLevel({
    solids: [{ ...flat, width: 300 }, { ...flat, x: 420, width: 1580 }],
    fakePits: [{ floor: { x: 300, y: 500, width: 120, height: geometry ? 20 : 120 }, spikes: { x: 300, y: 380, width: 120, height: 80 } }],
  }),
};
const kind = new URLSearchParams(location.search).get('kind');
if (kind !== 'shutterDoor' && kind !== 'drawbridge' && kind !== 'hiddenConveyor' && kind !== 'fakePit') throw new Error('Unknown fixture');
const world = new World({ ...levels[kind], spawn: { x: 65, y: 468 } });
const canvas = document.querySelector('canvas');
const output = document.querySelector('output');
if (!canvas || !output) throw new Error('Missing fixture elements');
const renderer = new CanvasRenderer(canvas);
const render = () => {
  renderer.render(world, { fps: 60, steps: 1 });
  output.textContent = `${world.deaths}:${world.snapshot().deathKind ?? 'none'}`;
};
const actions: Record<string, () => void> = {
  die: () => {
    if (kind === 'hiddenConveyor' || kind === 'fakePit') {
      runUntil(world, right, 200, () => world.player.x + world.player.width >= 296);
      world.update(dt, { ...right, jumpPressed: true });
    }
    runUntil(world, right, 600, () => world.deaths > 0);
    if (geometry) {
      // 강조 영역을 가리는 별도 연출만 제외한다. deathCause는 실제 사망 결과 그대로 둔다.
      world.taunt = null;
      world.deathMarks = [];
    }
  },
  almost: () => runUntil(world, idle, 119),
  last: () => world.update(dt, idle),
  outside: () => {
    world.player.x = 1500;
    runUntil(world, idle, 180);
  },
  return: () => { world.player.x = 65; },
  restart: () => world.update(dt, { ...idle, restartPressed: true }),
};
for (const [id, action] of Object.entries(actions)) {
  document.getElementById(id)?.addEventListener('click', () => { action(); render(); });
}
render();
