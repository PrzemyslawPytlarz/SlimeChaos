import * as THREE from 'three';
import { BaseArena, MapMetadata } from '../BaseArena';

export const ALL_MAPS: readonly MapMetadata[] = [
  // 1. Floating Courtyard
  {
    id: 'floating_courtyard',
    name: 'Floating Courtyard',
    description: 'Classic square sky courtyard with 4 raised corner terraces, central pedestal, crates, and bounce pads.',
    features: ['4 Corner Tiers', 'Center Pedestal', 'Bounce Pads', 'Crates'],
    accentColor: '#2ED573',
    theme: {
      skyTop: 0x4cc9f0,
      skyBottom: 0x90e0ef,
      fogColor: 0x7bdff2,
      platformMain: 0x5c7399,
      platformTrim: 0x52d17c,
      platformAccent: 0xffb703,
      ambientHex: 0xffffff,
      sunHex: 0xfff5d6,
    },
    build(arena: BaseArena) {
      arena.addTrimmedBox(0, 0, 0, 15, 1.3, 15, 0x52658c, 0x52d17c, 0.2);
      // 4 raised corners cleanly sitting on y=0 (height 1.15 -> topY=1.15)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addTrimmedBox(sx * 5.2, 1.15, sz * 5.2, 3.8, 1.15, 3.8, 0x6277a1, 0x7be89e, 0.18);
          arena.addBouncePad(sx * 2.75, 0, sz * 5.2, 0x2ed573);
        }
      }
      // Central pedestal
      arena.addTrimmedBox(0, 0.95, 0, 3.4, 0.95, 3.4, 0x48587a, 0xffd166, 0.18);
      // Pushable crates
      arena.addCrate(-2.4, 0, -2.4, 0.95, 0xff9f1c, 0x8d5524);
      arena.addCrate(2.4, 0, 2.4, 0.95, 0xff9f1c, 0x8d5524);
      arena.addCrate(-2.4, 0, 2.4, 0.95, 0xff9f1c, 0x8d5524);
      arena.addCrate(2.4, 0, -2.4, 0.95, 0xff9f1c, 0x8d5524);
      arena.addCrate(0, 0.95, 0, 0.9, 0xffb703, 0x8d5524);
      arena.addCrate(-5.2, 1.15, -5.2, 0.9, 0xffb703, 0x8d5524);
      arena.spawnPoints.push(
        { x: -4.2, y: 1.4, z: 0 },
        { x: 4.2, y: 1.4, z: 0 },
        { x: 0, y: 1.4, z: -4.2 },
        { x: 0, y: 1.4, z: 4.2 }
      );
    },
  },

  // 2. Stepped Pyramid
  {
    id: 'stepped_pyramid',
    name: 'Stepped Pyramid',
    description: 'Sun-drenched 3-tier golden ziggurat with corner bounce pads, tumbling crates, and glowing bumpers.',
    features: ['3-Tier Pyramid', 'Corner Bounce Pads', 'Bumpers', 'Crates'],
    accentColor: '#FFB703',
    theme: {
      skyTop: 0xffa630,
      skyBottom: 0xffe599,
      fogColor: 0xffcc70,
      platformMain: 0xd98a2b,
      platformTrim: 0xffd166,
      platformAccent: 0xff595e,
      ambientHex: 0xfff3d1,
      sunHex: 0xfff8e7,
    },
    build(arena: BaseArena) {
      // Tier 1 base
      arena.addTrimmedBox(0, 0, 0, 15.2, 1.2, 15.2, 0xc97b22, 0xf7c948, 0.2);
      // Tier 2
      arena.addTrimmedBox(0, 0.95, 0, 9.6, 0.95, 9.6, 0xb86b18, 0xffd966, 0.18);
      // Tier 3 summit
      arena.addTrimmedBox(0, 1.9, 0, 4.8, 0.95, 4.8, 0xa35a10, 0xffe885, 0.18);
      // Corner bounce pads
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addBouncePad(sx * 6.0, 0, sz * 6.0, 0x00d2d3, 14.5);
        }
      }
      // 4 bumpers on tier 2 corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addBumper(sx * 3.6, 0.95, sz * 3.6, 0xff4757);
        }
      }
      arena.addCrate(-5.8, 0, 0, 0.95, 0xe76f51, 0x6b2c1a);
      arena.addCrate(5.8, 0, 0, 0.95, 0xe76f51, 0x6b2c1a);
      arena.addCrate(0, 0, -5.8, 0.95, 0xe76f51, 0x6b2c1a);
      arena.addCrate(0, 0, 5.8, 0.95, 0xe76f51, 0x6b2c1a);
      arena.spawnPoints.push(
        { x: -5.8, y: 1.4, z: -2.8 },
        { x: 5.8, y: 1.4, z: 2.8 },
        { x: -2.8, y: 1.4, z: 5.8 },
        { x: 2.8, y: 1.4, z: -5.8 }
      );
    },
  },

  // 3. Twin Bridges
  {
    id: 'twin_bridges',
    name: 'Twin Bridges',
    description: 'Two sunlit islands joined by twin narrow bridges and a central gliding shuttle platform.',
    features: ['2 Islands', 'Twin Bridges', 'Central Shuttle', 'Bumpers'],
    accentColor: '#00B4D8',
    theme: {
      skyTop: 0x3a86ff,
      skyBottom: 0xa2d2ff,
      fogColor: 0x7cc6fe,
      platformMain: 0x457b9d,
      platformTrim: 0x4ecdc4,
      platformAccent: 0xff6b6b,
      ambientHex: 0xf1faee,
      sunHex: 0xffffff,
    },
    build(arena: BaseArena) {
      // Left & right islands (x = -5.1 and x = +5.1, width 5.2, depth 14.4)
      arena.addTrimmedBox(-5.1, 0, 0, 5.2, 1.3, 14.4, 0x3b698a, 0x4ecdc4, 0.2);
      arena.addTrimmedBox(5.1, 0, 0, 5.2, 1.3, 14.4, 0x3b698a, 0x4ecdc4, 0.2);
      // North & south narrow bridges spanning gap [-2.5 .. +2.5] cleanly (width 4.96 so zero overlap)
      arena.addTrimmedBox(0, 0, -5.1, 4.96, 0.7, 2.5, 0x7c5338, 0xe9c46a, 0.14);
      arena.addTrimmedBox(0, 0, 5.1, 4.96, 0.7, 2.5, 0x7c5338, 0xe9c46a, 0.14);
      // Raised perches on islands
      arena.addTrimmedBox(-5.6, 1.1, 0, 2.4, 1.1, 3.6, 0x2b506b, 0x90e0ef, 0.16);
      arena.addTrimmedBox(5.6, 1.1, 0, 2.4, 1.1, 3.6, 0x2b506b, 0x90e0ef, 0.16);
      // Central gliding shuttle running N-S cleanly inside gap (-2.4..+2.4, width 3.6)
      arena.addMovingPlatform({
        start: { x: 0, y: -0.22, z: -2.2 },
        end: { x: 0, y: -0.22, z: 2.2 },
        width: 3.6,
        height: 0.44,
        depth: 2.6,
        speed: 1.5,
        baseColor: 0xe63946,
        trimColor: 0xffd166,
      });
      arena.addBumper(-4.5, 0, -4.8, 0xff6b6b);
      arena.addBumper(4.5, 0, 4.8, 0xff6b6b);
      arena.addCrate(-4.8, 0, 3.6, 0.95);
      arena.addCrate(4.8, 0, -3.6, 0.95);
      arena.addCrate(-5.6, 1.1, 0, 0.92);
      arena.addCrate(5.6, 1.1, 0, 0.92);
      arena.spawnPoints.push(
        { x: -4.4, y: 1.4, z: -2.4 },
        { x: 4.4, y: 1.4, z: -2.4 },
        { x: -4.4, y: 1.4, z: 2.4 },
        { x: 4.4, y: 1.4, z: 2.4 }
      );
    },
  },

  // 4. Factory Conveyors
  {
    id: 'factory_conveyors',
    name: 'Factory Conveyors',
    description: 'Industrial foundry with counter-sliding central conveyor decks, elevated catwalks, bumpers, and launch pads.',
    features: ['2 Counter Conveyors', 'Catwalks', 'Bumpers', 'Bounce Pads'],
    accentColor: '#FF7F50',
    theme: {
      skyTop: 0x2b2d42,
      skyBottom: 0x5c6282,
      fogColor: 0x3b405c,
      platformMain: 0x4a4e69,
      platformTrim: 0xf4a261,
      platformAccent: 0xffd166,
      ambientHex: 0xdbe2ef,
      sunHex: 0xffedd5,
    },
    build(arena: BaseArena) {
      // North & south steel decks
      arena.addTrimmedBox(0, 0, -5.2, 15.0, 1.3, 4.6, 0x3d405b, 0x8d99ae, 0.18);
      arena.addTrimmedBox(0, 0, 5.2, 15.0, 1.3, 4.6, 0x3d405b, 0x8d99ae, 0.18);
      // Side steel ledges connecting N & S
      arena.addTrimmedBox(-6.3, 0, 0, 2.4, 1.3, 5.76, 0x3d405b, 0xf4a261, 0.18);
      arena.addTrimmedBox(6.3, 0, 0, 2.4, 1.3, 5.76, 0x3d405b, 0xf4a261, 0.18);
      // Elevated catwalks at far edges
      arena.addTrimmedBox(0, 1.25, -6.2, 8.6, 1.25, 2.0, 0x2b2d42, 0xffd166, 0.16);
      arena.addTrimmedBox(0, 1.25, 6.2, 8.6, 1.25, 2.0, 0x2b2d42, 0xffd166, 0.16);
      // Two counter-sliding central conveyor platforms cleanly inside [-5.0..+5.0] x [-2.8..+2.8]
      arena.addMovingPlatform({
        start: { x: -2.5, y: -0.22, z: -1.4 },
        end: { x: 2.5, y: -0.22, z: -1.4 },
        width: 4.4,
        height: 0.44,
        depth: 2.3,
        speed: 1.7,
        phase: 0,
        baseColor: 0x222536,
        trimColor: 0xff9f1c,
      });
      arena.addMovingPlatform({
        start: { x: 2.5, y: -0.22, z: 1.4 },
        end: { x: -2.5, y: -0.22, z: 1.4 },
        width: 4.4,
        height: 0.44,
        depth: 2.3,
        speed: 1.7,
        phase: 0,
        baseColor: 0x222536,
        trimColor: 0x00d2d3,
      });
      arena.addBouncePad(-6.1, 0, 0, 0x2ed573, 14.2);
      arena.addBouncePad(6.1, 0, 0, 0x2ed573, 14.2);
      arena.addBumper(-3.5, 0, -4.1, 0xff595e);
      arena.addBumper(3.5, 0, 4.1, 0xff595e);
      arena.addCrate(3.4, 0, -4.2, 0.92, 0xf4a261, 0x2b2d42);
      arena.addCrate(-3.4, 0, 4.2, 0.92, 0xf4a261, 0x2b2d42);
      arena.addCrate(0, 1.25, -6.2, 0.92, 0xffd166, 0x2b2d42);
      arena.addCrate(0, 1.25, 6.2, 0.92, 0xffd166, 0x2b2d42);
      arena.spawnPoints.push(
        { x: -4.2, y: 1.4, z: -4.4 },
        { x: 4.2, y: 1.4, z: -4.4 },
        { x: -4.2, y: 1.4, z: 4.4 },
        { x: 4.2, y: 1.4, z: 4.4 }
      );
    },
  },

  // 5. Sky Platforms
  {
    id: 'sky_platforms',
    name: 'Sky Platforms',
    description: 'Central meadow island ringed by 4 floating outer islands, 2 vertical elevators, 2 shuttles, and 4 bounce pads.',
    features: ['5 Floating Islands', '2 Elevators', '2 Shuttles', '4 Bounce Pads'],
    accentColor: '#38BDF8',
    theme: {
      skyTop: 0x38bdf8,
      skyBottom: 0xe0f2fe,
      fogColor: 0xbae6fd,
      platformMain: 0x7c5836,
      platformTrim: 0x4ade80,
      platformAccent: 0xfacc15,
      ambientHex: 0xffffff,
      sunHex: 0xfffbe6,
    },
    build(arena: BaseArena) {
      // Central grass island
      arena.addTrimmedBox(0, 0, 0, 6.2, 1.3, 6.2, 0x8b5e34, 0x4ade80, 0.22);
      // 4 outer islands (offset cleanly at +-5.8)
      arena.addTrimmedBox(-5.8, 0.4, -5.8, 3.6, 1.1, 3.6, 0x8b5e34, 0x5eead4, 0.2);
      arena.addTrimmedBox(5.8, 0.4, -5.8, 3.6, 1.1, 3.6, 0x8b5e34, 0x5eead4, 0.2);
      arena.addTrimmedBox(-5.8, 0.4, 5.8, 3.6, 1.1, 3.6, 0x8b5e34, 0x5eead4, 0.2);
      arena.addTrimmedBox(5.8, 0.4, 5.8, 3.6, 1.1, 3.6, 0x8b5e34, 0x5eead4, 0.2);
      // 2 vertical elevators (East & West)
      arena.addMovingPlatform({
        start: { x: -5.4, y: -0.25, z: 0 },
        end: { x: -5.4, y: 1.55, z: 0 },
        width: 2.6,
        height: 0.42,
        depth: 2.6,
        speed: 1.4,
        phase: 0,
        baseColor: 0x6366f1,
        trimColor: 0xfacc15,
      });
      arena.addMovingPlatform({
        start: { x: 5.4, y: -0.25, z: 0 },
        end: { x: 5.4, y: 1.55, z: 0 },
        width: 2.6,
        height: 0.42,
        depth: 2.6,
        speed: 1.4,
        phase: Math.PI,
        baseColor: 0x6366f1,
        trimColor: 0xfacc15,
      });
      // 2 horizontal shuttles (North & South)
      arena.addMovingPlatform({
        start: { x: -2.2, y: -0.1, z: -5.4 },
        end: { x: 2.2, y: -0.1, z: -5.4 },
        width: 2.6,
        height: 0.42,
        depth: 2.4,
        speed: 1.55,
        phase: 0,
        baseColor: 0x0ea5e9,
        trimColor: 0xfde047,
      });
      arena.addMovingPlatform({
        start: { x: 2.2, y: -0.1, z: 5.4 },
        end: { x: -2.2, y: -0.1, z: 5.4 },
        width: 2.6,
        height: 0.42,
        depth: 2.4,
        speed: 1.55,
        phase: 0,
        baseColor: 0x0ea5e9,
        trimColor: 0xfde047,
      });
      // 4 bounce pads on central island corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addBouncePad(sx * 2.1, 0, sz * 2.1, 0x22c55e, 13.8);
        }
      }
      arena.addCrate(-1.1, 0, -1.1, 0.95, 0xfacc15, 0x8b5e34);
      arena.addCrate(1.1, 0, 1.1, 0.95, 0xfacc15, 0x8b5e34);
      arena.spawnPoints.push(
        { x: -1.8, y: 1.4, z: 0 },
        { x: 1.8, y: 1.4, z: 0 },
        { x: 0, y: 1.4, z: -1.8 },
        { x: 0, y: 1.4, z: 1.8 }
      );
    },
  },

  // 6. Pinball Palace
  {
    id: 'pinball_palace',
    name: 'Pinball Palace',
    description: 'Neon arcade table packed with 6 glowing pinball bumpers, raised corner balconies, launch pads, and crates.',
    features: ['6 Glowing Bumpers', 'Corner Balconies', 'Launch Pads', 'Crates'],
    accentColor: '#FF2E93',
    theme: {
      skyTop: 0x240046,
      skyBottom: 0x5a189a,
      fogColor: 0x3c096c,
      platformMain: 0x2d1b4e,
      platformTrim: 0x483178,
      platformAccent: 0xff2e93,
      ambientHex: 0xf3d9ff,
      sunHex: 0xffffff,
    },
    build(arena: BaseArena) {
      arena.addTrimmedBox(0, 0, 0, 15.2, 1.2, 15.2, 0x241442, 0x483178, 0.2);
      // Raised corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addTrimmedBox(sx * 5.7, 1.0, sz * 5.7, 3.2, 1.0, 3.2, 0x3c1e70, 0x00f5d4, 0.16);
        }
      }
      // 6 glowing pinball bumpers in classic arcade triangle/hex pattern
      const bumperCoords: Array<[number, number, number]> = [
        [-3.2, -2.5, 0xff2e93],
        [3.2, -2.5, 0xff2e93],
        [-3.2, 2.5, 0x00f5d4],
        [3.2, 2.5, 0x00f5d4],
        [0, -4.6, 0xffbe0b],
        [0, 4.6, 0xffbe0b],
      ];
      for (const [bx, bz, col] of bumperCoords) {
        arena.addBumper(bx, 0, bz, col);
      }
      // Launch pads on West & East
      arena.addBouncePad(-5.8, 0, 0, 0xffbe0b, 14.2);
      arena.addBouncePad(5.8, 0, 0, 0xffbe0b, 14.2);
      arena.addCrate(0, 0, 0, 0.95, 0x9b5de5, 0x00f5d4);
      arena.addCrate(-1.4, 0, 0, 0.9, 0xf15bb5, 0xffbe0b);
      arena.addCrate(-5.7, 1.0, -5.7, 0.92, 0x9b5de5, 0x00f5d4);
      arena.addCrate(5.7, 1.0, 5.7, 0.92, 0xf15bb5, 0xffbe0b);
      arena.spawnPoints.push(
        { x: -4.2, y: 1.4, z: 0 },
        { x: 4.2, y: 1.4, z: 0 },
        { x: 0, y: 1.4, z: -2.2 },
        { x: 0, y: 1.4, z: 2.2 }
      );
    },
  },

  // 7. Volcano Caldera
  {
    id: 'volcano_caldera',
    name: 'Volcano Caldera',
    description: 'Obsidian ring surrounding an open glowing magma pit, connected by 4 narrow spokes to a central volcanic spire.',
    features: ['Open Magma Pit', '4 Narrow Spokes', 'Center Spire', 'Bounce Pads'],
    accentColor: '#FF4500',
    theme: {
      skyTop: 0x3d0c02,
      skyBottom: 0xb83300,
      fogColor: 0x6b1c08,
      platformMain: 0x2b2629,
      platformTrim: 0x4f444a,
      platformAccent: 0xff5400,
      ambientHex: 0xffb38a,
      sunHex: 0xffcc99,
    },
    build(arena: BaseArena) {
      // Glowing visual magma pit far below (y = -3.4) so players clearly see the lethal void!
      const magma = new THREE.Mesh(
        new THREE.CircleGeometry(6.2, 28),
        new THREE.MeshBasicMaterial({ color: 0xff4500 })
      );
      magma.rotation.x = -Math.PI / 2;
      magma.position.y = -3.4;
      arena.addDecorMesh(magma);

      // 4 outer ring sides (forming a square ring around open center hole [-4.4..+4.4])
      arena.addTrimmedBox(0, 0, -5.9, 15.0, 1.3, 3.2, 0x292326, 0x574c52, 0.18);
      arena.addTrimmedBox(0, 0, 5.9, 15.0, 1.3, 3.2, 0x292326, 0x574c52, 0.18);
      arena.addTrimmedBox(-5.9, 0, 0, 3.2, 1.3, 8.56, 0x292326, 0x574c52, 0.18);
      arena.addTrimmedBox(5.9, 0, 0, 3.2, 1.3, 8.56, 0x292326, 0x574c52, 0.18);

      // 4 narrow spokes connecting outer ring to center island (width 2.0, cleanly non-overlapping)
      arena.addTrimmedBox(0, 0, -3.15, 2.0, 0.85, 2.26, 0x3d2f33, 0xff6d00, 0.14);
      arena.addTrimmedBox(0, 0, 3.15, 2.0, 0.85, 2.26, 0x3d2f33, 0xff6d00, 0.14);
      arena.addTrimmedBox(-3.15, 0, 0, 2.26, 0.85, 2.0, 0x3d2f33, 0xff6d00, 0.14);
      arena.addTrimmedBox(3.15, 0, 0, 2.26, 0.85, 2.0, 0x3d2f33, 0xff6d00, 0.14);

      // Central volcanic spire platform
      arena.addTrimmedBox(0, 0.45, 0, 4.0, 1.4, 4.0, 0x2b2124, 0xff5400, 0.18);
      arena.addTrimmedBox(0, 1.35, 0, 1.8, 0.9, 1.8, 0x1f1719, 0xff9e00, 0.16);

      // Corner bounce pads & crates
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addBouncePad(sx * 5.9, 0, sz * 5.9, 0xff9e00, 14.0);
        }
      }
      arena.addCrate(-5.9, 0, -2.5, 0.92, 0xff6d00, 0x292326);
      arena.addCrate(5.9, 0, 2.5, 0.92, 0xff6d00, 0x292326);
      arena.addCrate(-5.9, 0, 2.5, 0.92, 0xff6d00, 0x292326);
      arena.addCrate(5.9, 0, -2.5, 0.92, 0xff6d00, 0x292326);
      arena.spawnPoints.push(
        { x: 0, y: 1.4, z: -5.8 },
        { x: 0, y: 1.4, z: 5.8 },
        { x: -5.8, y: 1.4, z: 0 },
        { x: 5.8, y: 1.4, z: 0 }
      );
    },
  },

  // 8. Iceberg Drift
  {
    id: 'iceberg_drift',
    name: 'Iceberg Drift',
    description: 'Glacial main island ringed by 4 drifting ice-floe moving platforms, frosty crates, and bounce pads.',
    features: ['4 Drifting Ice Floes', 'Glacial Ridge', 'Frosty Crates', 'Bounce Pads'],
    accentColor: '#72EFDD',
    theme: {
      skyTop: 0x0077b6,
      skyBottom: 0xcaf0f8,
      fogColor: 0x90e0ef,
      platformMain: 0x48cae4,
      platformTrim: 0xe0fbfc,
      platformAccent: 0x00b4d8,
      ambientHex: 0xffffff,
      sunHex: 0xe6f9ff,
    },
    build(arena: BaseArena) {
      // Main glacial center island
      arena.addTrimmedBox(0, 0, 0, 9.2, 1.3, 9.2, 0x3db7d8, 0xe8fbff, 0.22);
      // Raised ice ridge
      arena.addTrimmedBox(0, 1.05, 0, 3.4, 1.05, 3.4, 0x56cfe1, 0xffffff, 0.18);
      // 4 drifting ice-floe moving platforms orbiting/gliding outside the main island
      arena.addMovingPlatform({
        start: { x: -3.0, y: -0.22, z: -6.4 },
        end: { x: 3.0, y: -0.22, z: -6.4 },
        width: 3.4,
        height: 0.44,
        depth: 2.8,
        speed: 1.25,
        phase: 0,
        baseColor: 0x48cae4,
        trimColor: 0xffffff,
      });
      arena.addMovingPlatform({
        start: { x: 3.0, y: -0.22, z: 6.4 },
        end: { x: -3.0, y: -0.22, z: 6.4 },
        width: 3.4,
        height: 0.44,
        depth: 2.8,
        speed: 1.25,
        phase: 0,
        baseColor: 0x48cae4,
        trimColor: 0xffffff,
      });
      arena.addMovingPlatform({
        start: { x: -6.4, y: -0.22, z: 3.0 },
        end: { x: -6.4, y: -0.22, z: -3.0 },
        width: 2.8,
        height: 0.44,
        depth: 3.4,
        speed: 1.25,
        phase: Math.PI * 0.5,
        baseColor: 0x48cae4,
        trimColor: 0xffffff,
      });
      arena.addMovingPlatform({
        start: { x: 6.4, y: -0.22, z: -3.0 },
        end: { x: 6.4, y: -0.22, z: 3.0 },
        width: 2.8,
        height: 0.44,
        depth: 3.4,
        speed: 1.25,
        phase: Math.PI * 0.5,
        baseColor: 0x48cae4,
        trimColor: 0xffffff,
      });
      arena.addBouncePad(-3.4, 0, -3.4, 0x00f5d4, 13.8);
      arena.addBouncePad(3.4, 0, 3.4, 0x00f5d4, 13.8);
      arena.addCrate(3.1, 0, -2.6, 0.94, 0x90e0ef, 0x0077b6);
      arena.addCrate(-3.1, 0, 2.6, 0.94, 0x90e0ef, 0x0077b6);
      arena.addCrate(-3.1, 0, -1.8, 0.94, 0x90e0ef, 0x0077b6);
      arena.addCrate(3.1, 0, 1.8, 0.94, 0x90e0ef, 0x0077b6);
      arena.spawnPoints.push(
        { x: -3.2, y: 1.4, z: 0 },
        { x: 3.2, y: 1.4, z: 0 },
        { x: 0, y: 1.4, z: -3.2 },
        { x: 0, y: 1.4, z: 3.2 }
      );
    },
  },

  // 9. Castle Battlements
  {
    id: 'castle_battlements',
    name: 'Castle Battlements',
    description: 'Royal stone courtyard crowned by 4 tall corner watchtowers, a central keep, bumpers, and jump pads.',
    features: ['4 Corner Towers', 'Central Keep', 'Bumpers', 'Bounce Pads'],
    accentColor: '#9B51E0',
    theme: {
      skyTop: 0x5c7cfa,
      skyBottom: 0xc5d6ff,
      fogColor: 0x91a7ff,
      platformMain: 0x6c757d,
      platformTrim: 0xadb5bd,
      platformAccent: 0xe63946,
      ambientHex: 0xffffff,
      sunHex: 0xfff5e4,
    },
    build(arena: BaseArena) {
      arena.addTrimmedBox(0, 0, 0, 15.0, 1.3, 15.0, 0x59626b, 0xb8c0c8, 0.2);
      // 4 tall corner towers
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addTrimmedBox(sx * 5.7, 1.6, sz * 5.7, 3.2, 1.6, 3.2, 0x495057, 0xe63946, 0.22);
          arena.addBouncePad(sx * 3.1, 0, sz * 5.7, 0xffc312, 14.6);
        }
      }
      // Central keep
      arena.addTrimmedBox(0, 1.1, 0, 4.2, 1.1, 4.2, 0x495057, 0x9b51e0, 0.2);
      arena.addBumper(-4.2, 0, 0, 0x9b51e0);
      arena.addBumper(4.2, 0, 0, 0x9b51e0);
      arena.addCrate(0, 1.1, 0, 0.94, 0xd4a373, 0x5c3d2e);
      arena.addCrate(0, 0, -4.4, 0.94, 0xd4a373, 0x5c3d2e);
      arena.addCrate(0, 0, 4.4, 0.94, 0xd4a373, 0x5c3d2e);
      arena.addCrate(-5.7, 1.6, -5.7, 0.94, 0xd4a373, 0x5c3d2e);
      arena.addCrate(5.7, 1.6, 5.7, 0.94, 0xd4a373, 0x5c3d2e);
      arena.addCrate(-5.7, 1.6, 5.7, 0.94, 0xd4a373, 0x5c3d2e);
      arena.spawnPoints.push(
        { x: -3.2, y: 1.4, z: -2.8 },
        { x: 3.2, y: 1.4, z: -2.8 },
        { x: -3.2, y: 1.4, z: 2.8 },
        { x: 3.2, y: 1.4, z: 2.8 }
      );
    },
  },

  // 10. Bamboo Garden
  {
    id: 'bamboo_garden',
    name: 'Bamboo Garden',
    description: 'Serene cherry-blossom koi pond with stone garden decks, lily-pad pillars, a gliding bamboo ferry raft, and lantern crates.',
    features: ['Bamboo Ferry Raft', 'Lily-Pad Pillars', 'Lantern Crates', 'Bounce Pads'],
    accentColor: '#FF70A6',
    theme: {
      skyTop: 0xffcad4,
      skyBottom: 0xffe5ec,
      fogColor: 0xffd6e0,
      platformMain: 0x588157,
      platformTrim: 0x99d98c,
      platformAccent: 0xff70a6,
      ambientHex: 0xfff0f5,
      sunHex: 0xfff8eb,
    },
    build(arena: BaseArena) {
      // Tranquil visual koi pond sheet far below (y = -2.2)
      const pond = new THREE.Mesh(
        new THREE.CircleGeometry(10.5, 32),
        new THREE.MeshBasicMaterial({ color: 0x2ec4b6, transparent: true, opacity: 0.72 })
      );
      pond.rotation.x = -Math.PI / 2;
      pond.position.y = -2.2;
      arena.addDecorMesh(pond);

      // North & South zen garden banks
      arena.addTrimmedBox(0, 0, -5.2, 14.2, 1.2, 4.4, 0x4a7043, 0xa3d977, 0.2);
      arena.addTrimmedBox(0, 0, 5.2, 14.2, 1.2, 4.4, 0x4a7043, 0xa3d977, 0.2);
      // Lily-pad stone pillars in left/right pond
      arena.addTrimmedBox(-5.2, 0.25, 0, 3.2, 1.1, 3.2, 0x3b6e4c, 0x76c893, 0.18);
      arena.addTrimmedBox(5.2, 0.25, 0, 3.2, 1.1, 3.2, 0x3b6e4c, 0x76c893, 0.18);
      // Elevated cherry-blossom shrines
      arena.addTrimmedBox(-5.2, 1.0, -5.5, 2.8, 1.0, 2.8, 0x9d4edd, 0xff70a6, 0.18);
      arena.addTrimmedBox(5.2, 1.0, 5.5, 2.8, 1.0, 2.8, 0x9d4edd, 0xff70a6, 0.18);
      // Gliding bamboo ferry raft through the middle pond
      arena.addMovingPlatform({
        start: { x: -1.8, y: -0.2, z: 0 },
        end: { x: 1.8, y: -0.2, z: 0 },
        width: 3.4,
        height: 0.4,
        depth: 4.8,
        speed: 1.35,
        baseColor: 0x9c6644,
        trimColor: 0xd4a373,
      });
      arena.addBouncePad(-5.2, 0.25, 0, 0xff70a6, 13.8);
      arena.addBouncePad(5.2, 0.25, 0, 0xff70a6, 13.8);
      arena.addCrate(2.5, 0, -4.8, 0.92, 0xffb703, 0xd62828);
      arena.addCrate(-2.5, 0, 4.8, 0.92, 0xffb703, 0xd62828);
      arena.addCrate(0, 0, -5.2, 0.92, 0xffb703, 0xd62828);
      arena.addCrate(0, 0, 5.2, 0.92, 0xffb703, 0xd62828);
      arena.spawnPoints.push(
        { x: -3.2, y: 1.4, z: -4.8 },
        { x: 3.2, y: 1.4, z: -4.8 },
        { x: -3.2, y: 1.4, z: 4.8 },
        { x: 3.2, y: 1.4, z: 4.8 }
      );
    },
  },

  // 11. Cyber Grid
  {
    id: 'cyber_grid',
    name: 'Cyber Grid',
    description: 'Synthwave neon deck crossed by an elevated glowing cyan/magenta + overpass, 4 jump pads, bumpers, and data crates.',
    features: ['Glowing + Overpass', '4 Jump Pads', 'Synth Bumpers', 'Data Crates'],
    accentColor: '#00F5D4',
    theme: {
      skyTop: 0x0b0924,
      skyBottom: 0x261447,
      fogColor: 0x160f33,
      platformMain: 0x1a1438,
      platformTrim: 0x2a1f5c,
      platformAccent: 0x00f5d4,
      ambientHex: 0x90e0ef,
      sunHex: 0xff70a6,
    },
    build(arena: BaseArena) {
      arena.addTrimmedBox(0, 0, 0, 15.2, 1.1, 15.2, 0x140f2d, 0x281e59, 0.18);
      // Glowing + overpass cleanly split into center hub + 4 arms (zero coplanar overlap!)
      arena.addTrimmedBox(0, 1.35, 0, 2.8, 0.35, 2.8, 0xff007f, 0x00f5d4, 0.12);
      arena.addTrimmedBox(0, 1.35, -3.9, 2.4, 0.35, 4.9, 0x7209b7, 0x00f5d4, 0.12);
      arena.addTrimmedBox(0, 1.35, 3.9, 2.4, 0.35, 4.9, 0x7209b7, 0x00f5d4, 0.12);
      arena.addTrimmedBox(-3.9, 1.35, 0, 4.9, 0.35, 2.4, 0x7209b7, 0xff2e93, 0.12);
      arena.addTrimmedBox(3.9, 1.35, 0, 4.9, 0.35, 2.4, 0x7209b7, 0xff2e93, 0.12);
      // 4 jump pads in quadrants
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          arena.addBouncePad(sx * 4.5, 0, sz * 4.5, 0x00f5d4, 14.2);
        }
      }
      arena.addBumper(-4.5, 0, -1.8, 0xff2e93);
      arena.addBumper(4.5, 0, 1.8, 0xff2e93);
      arena.addCrate(4.4, 0, -2.5, 0.92, 0x00f5d4, 0x1a1438);
      arena.addCrate(-4.4, 0, 2.5, 0.92, 0xff2e93, 0x1a1438);
      arena.addCrate(0, 1.35, -3.9, 0.9, 0x00f5d4, 0x1a1438);
      arena.addCrate(0, 1.35, 3.9, 0.9, 0xff2e93, 0x1a1438);
      arena.spawnPoints.push(
        { x: -4.2, y: 1.4, z: -4.2 },
        { x: 4.2, y: 1.4, z: -4.2 },
        { x: -4.2, y: 1.4, z: 4.2 },
        { x: 4.2, y: 1.4, z: 4.2 }
      );
    },
  },

  // 12. Candy Carousel
  {
    id: 'candy_carousel',
    name: 'Candy Carousel',
    description: 'Frosted cake island with 4 radially sliding waffle platforms, gumdrop bumpers, marshmallow crates, and bounce pads.',
    features: ['4 Waffle Sliders', 'Gumdrop Bumpers', 'Marshmallow Crates', 'Bounce Pads'],
    accentColor: '#FF5DA2',
    theme: {
      skyTop: 0xff8fab,
      skyBottom: 0xffe5ec,
      fogColor: 0xffb3c6,
      platformMain: 0xffc8dd,
      platformTrim: 0xfff0f5,
      platformAccent: 0xff5da2,
      ambientHex: 0xffffff,
      sunHex: 0xfff9e6,
    },
    build(arena: BaseArena) {
      // Frosted center cake island
      arena.addTrimmedBox(0, 0, 0, 9.4, 1.3, 9.4, 0xf28482, 0xfff1f5, 0.24);
      // Frosting center tier
      arena.addTrimmedBox(0, 0.95, 0, 3.6, 0.95, 3.6, 0xffafcc, 0x72efdd, 0.18);
      // 4 radially sliding waffle platforms extending cleanly outside center island
      arena.addMovingPlatform({
        start: { x: 0, y: -0.22, z: -6.1 },
        end: { x: 0, y: -0.22, z: -8.0 },
        width: 3.4,
        height: 0.44,
        depth: 2.6,
        speed: 1.7,
        phase: 0,
        baseColor: 0xe09f3e,
        trimColor: 0xffd166,
      });
      arena.addMovingPlatform({
        start: { x: 0, y: -0.22, z: 6.1 },
        end: { x: 0, y: -0.22, z: 8.0 },
        width: 3.4,
        height: 0.44,
        depth: 2.6,
        speed: 1.7,
        phase: Math.PI,
        baseColor: 0xe09f3e,
        trimColor: 0xffd166,
      });
      arena.addMovingPlatform({
        start: { x: -6.1, y: -0.22, z: 0 },
        end: { x: -8.0, y: -0.22, z: 0 },
        width: 2.6,
        height: 0.44,
        depth: 3.4,
        speed: 1.7,
        phase: Math.PI * 0.5,
        baseColor: 0xe09f3e,
        trimColor: 0xffd166,
      });
      arena.addMovingPlatform({
        start: { x: 6.1, y: -0.22, z: 0 },
        end: { x: 8.0, y: -0.22, z: 0 },
        width: 2.6,
        height: 0.44,
        depth: 3.4,
        speed: 1.7,
        phase: Math.PI * 1.5,
        baseColor: 0xe09f3e,
        trimColor: 0xffd166,
      });
      // Gumdrop bumpers & bounce pads
      arena.addBumper(-3.3, 0, -3.3, 0xff5da2);
      arena.addBumper(3.3, 0, 3.3, 0x00bbf9);
      arena.addBouncePad(3.3, 0, -3.3, 0x72efdd, 13.8);
      arena.addBouncePad(-3.3, 0, 3.3, 0xfee440, 13.8);
      // Marshmallow crates
      arena.addCrate(-2.4, 0, 0.8, 0.92, 0xffffff, 0xffafcc);
      arena.addCrate(2.4, 0, -0.8, 0.92, 0xffffff, 0xa2d2ff);
      arena.addCrate(0.8, 0, 2.4, 0.92, 0xffffff, 0xffafcc);
      arena.addCrate(-0.8, 0, -2.4, 0.92, 0xffffff, 0xa2d2ff);
      arena.spawnPoints.push(
        { x: -2.8, y: 1.4, z: -1.4 },
        { x: 2.8, y: 1.4, z: 1.4 },
        { x: -1.4, y: 1.4, z: 2.8 },
        { x: 1.4, y: 1.4, z: -2.8 }
      );
    },
  },
];
