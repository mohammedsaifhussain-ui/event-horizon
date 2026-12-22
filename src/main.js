import './style.css';
import { Engine } from './core/Engine.js';
import { SingularityCore } from './world/SingularityCore.js';
import { Hypercube4D } from './world/Hypercube4D.js';
import { Satellites } from './world/Satellites.js';
import { Particles } from './world/Particles.js';
import { PeerOrbs } from './world/PeerOrbs.js';

const peerOrbs = new PeerOrbs();
const engine = new Engine(document.getElementById('webgl'), peerOrbs);
engine.add(new SingularityCore());
engine.add(new Hypercube4D());
engine.add(new Satellites());
engine.add(new Particles(42000));
engine.add(peerOrbs);
engine.start();
