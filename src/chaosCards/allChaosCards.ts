import { GIANT_SCALE_MULTIPLIER, TINY_SCALE_MULTIPLIER } from '../player/PlayerStats';
import { ChaosCardDefinition, defineChaosCard } from './BaseChaosCard';

export const ALL_CHAOS_CARDS: readonly ChaosCardDefinition[] = [
  // =========================================================================
  // ORIGINAL / CORE (10)
  // =========================================================================
  defineChaosCard(
    {
      id: 'move_or_die',
      number: 1,
      name: "Don't Stop!",
      category: 'RULE',
      description: 'Stop moving for more than 1.5 seconds and you shatter! Keep those feet moving.',
      conflictTags: ['#rule_move'],
    },
    {
      onFixedUpdate(ctx) {
        if (ctx.elapsed < 1.2) return;
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue; // Protect turret pilot!
          if (p.standingStillTime > 1.55) {
            ctx.eliminatePlayer(p.id, null, "Stopped Moving (Don't Stop!)");
          }
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'moon_gravity',
      number: 2,
      name: 'Moon Gravity',
      category: 'PHYSICS',
      description: 'Low lunar gravity (0.45×) makes every jump soar across the arena.',
      conflictTags: ['#gravity'],
    },
    {
      modifyPlayerStats(stats) {
        stats.gravityScale = 0.45;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'heavy_boots',
      number: 3,
      name: 'Heavy Boots',
      category: 'PHYSICS',
      description: 'Crushing 1.85× gravity keeps jumps short, stompy, and grounded.',
      conflictTags: ['#gravity'],
    },
    {
      modifyPlayerStats(stats) {
        stats.gravityScale = 1.85;
        stats.knockbackTakenMultiplier *= 0.85;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'turbo_speed',
      number: 4,
      name: 'Turbo Speed',
      category: 'MOVEMENT',
      description: 'Everyone sprints 42% faster for wild high-tempo dodges.',
      conflictTags: ['#speed'],
    },
    {
      modifyPlayerStats(stats) {
        stats.walkSpeed *= 1.42;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'ice_rink',
      number: 5,
      name: 'Ice Rink',
      category: 'PHYSICS',
      description: 'Turns the entire arena floor into slippery ice! Plan your turns early.',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.iceSlippery = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'mega_knockback',
      number: 6,
      name: 'Mega Knockback',
      category: 'COMBAT',
      description: 'All hits, bumps, and shockwaves send players flying 1.85× farther!',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.knockbackDealtMultiplier *= 1.85;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'giant_mode',
      number: 7,
      name: 'Giant Mode',
      category: 'SIZE',
      description: 'Everyone grows to 1.67× normal size with heavyweight shoves!',
      conflictTags: ['#size'],
    },
    {
      modifyPlayerStats(stats) {
        stats.scaleMultiplier = GIANT_SCALE_MULTIPLIER;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'tiny_mode',
      number: 8,
      name: 'Tiny Mode',
      category: 'SIZE',
      description: 'Everyone shrinks to 0.60× normal size — nimble, chaotic micro-fighters!',
      conflictTags: ['#size'],
    },
    {
      modifyPlayerStats(stats) {
        stats.scaleMultiplier = TINY_SCALE_MULTIPLIER;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'explosive_death',
      number: 9,
      name: 'Explosive Death',
      category: 'COMBAT',
      description: 'Whenever a player shatters, they detonate in a shockwave blasting nearby rivals!',
      conflictTags: [],
    },
    {
      onPlayerEliminated(ctx, victim) {
        if (victim.movementLocked) return;
        const pos = victim.getPosition();
        ctx.broadcastExplosion(pos.x, pos.y, pos.z, 4.2, 11.5, false, victim.id);
      },
    }
  ),

  defineChaosCard(
    {
      id: 'body_swap',
      number: 10,
      name: 'Body Swap',
      category: 'CHAOS',
      description: 'Every 7.5 seconds, all players teleport and swap positions around the arena!',
      conflictTags: [],
    },
    {
      onRoundStart(_ctx, state) {
        state.timer = 7.5;
      },
      onFixedUpdate(ctx, dt, state) {
        state.timer = (state.timer ?? 7.5) - dt;
        if (state.timer <= 0) {
          state.timer = 7.5;
          const eligible = ctx.getAlivePlayers().filter((p) => !p.movementLocked);
          if (eligible.length >= 2) {
            const positions = eligible.map((p) => p.getPosition());
            for (let i = 0; i < eligible.length; i++) {
              const nextPos = positions[(i + 1) % eligible.length];
              eligible[i].setPosition(nextPos.x, nextPos.y + 0.15, nextPos.z);
              eligible[i].triggerSquash(-0.25);
            }
            ctx.audio.playPortal();
            ctx.addCameraTrauma(0.28);
            ctx.setBanner('BODY SWAP!', '#A55EEA');
          }
        }
      },
    }
  ),

  // =========================================================================
  // PHYSICS & WORLD (7)
  // =========================================================================
  defineChaosCard(
    {
      id: 'zero_g_float',
      number: 11,
      name: 'Zero-G Float',
      category: 'PHYSICS',
      description: 'Near-zero gravity (0.18×) lets players drift gracefully across gaps.',
      conflictTags: ['#gravity'],
    },
    {
      modifyPlayerStats(stats) {
        stats.gravityScale = 0.18;
        stats.jumpVelocity *= 0.72;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'super_trampoline',
      number: 12,
      name: 'Super Trampoline',
      category: 'PHYSICS',
      description: 'The entire arena turns bouncy — landing launches you straight back up!',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.superTrampoline = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'hurricane_wind',
      number: 13,
      name: 'Hurricane Wind',
      category: 'PHYSICS',
      description: 'Swirling gusts push players across the deck (capped so you can always push back!).',
      conflictTags: ['#wind'],
    },
    {
      onRoundStart(_ctx, state) {
        state.angle = Math.random() * Math.PI * 2;
      },
      onFixedUpdate(ctx, dt, state) {
        state.angle = (state.angle ?? 0) + dt * 0.45;
        const wx = Math.cos(state.angle) * 1.65;
        const wz = Math.sin(state.angle) * 1.65;
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          p.addExternalVelocityTarget(wx, wz);
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'black_hole',
      number: 14,
      name: 'Black Hole',
      category: 'PHYSICS',
      description: 'A swirling gravity vortex at the arena center pulls everyone gently inward.',
      conflictTags: ['#vortex'],
    },
    {
      onRoundStart(ctx) {
        ctx.entities.setBlackHole(true, 0, 0);
      },
      onFixedUpdate(ctx) {
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          const pos = p.getPosition();
          const dx = -pos.x;
          const dz = -pos.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.45) {
            const strength = Math.min(1.75, 0.85 + (1 - Math.min(1, d / 9)) * 0.9);
            p.addExternalVelocityTarget((dx / d) * strength, (dz / d) * strength);
          }
        }
      },
      onRoundEnd(ctx) {
        ctx.entities.setBlackHole(false);
      },
    }
  ),

  defineChaosCard(
    {
      id: 'hyper_time',
      number: 15,
      name: 'Hyper Time',
      category: 'PHYSICS',
      description: 'Fast-forward physics! Everything runs 1.28× faster.',
      conflictTags: ['#time'],
    },
    {
      onRoundStart(ctx) {
        ctx.timeScale = 1.28;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'slow_mo_matrix',
      number: 16,
      name: 'Slow-Mo Time',
      category: 'PHYSICS',
      description: 'Cinematic slow motion! Everything flows at 0.72× speed.',
      conflictTags: ['#time'],
    },
    {
      onRoundStart(ctx) {
        ctx.timeScale = 0.72;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'earthquake',
      number: 17,
      name: 'Earthquake',
      category: 'HAZARD',
      description: 'Periodic seismic tremors shake the camera and pop grounded players into the air!',
      conflictTags: [],
    },
    {
      onRoundStart(_ctx, state) {
        state.timer = 4.5;
      },
      onFixedUpdate(ctx, dt, state) {
        state.timer = (state.timer ?? 4.5) - dt;
        if (state.timer <= 0) {
          state.timer = 4.8 + Math.random() * 1.8;
          ctx.addCameraTrauma(0.62);
          ctx.audio.playStomp();
          for (const p of ctx.getAlivePlayers()) {
            if (p.movementLocked || !p.isGrounded) continue;
            const ang = Math.random() * Math.PI * 2;
            p.addKnockback(Math.cos(ang) * 3.0, 6.2, Math.sin(ang) * 3.0, true);
          }
        }
      },
    }
  ),

  // =========================================================================
  // MOVEMENT, JUMP & CONTROLS (8)
  // =========================================================================
  defineChaosCard(
    {
      id: 'snail_pace',
      number: 18,
      name: 'Snail Pace',
      category: 'MOVEMENT',
      description: 'Slows walk speed by 35% — every step becomes a tactical commitment.',
      conflictTags: ['#speed'],
    },
    {
      modifyPlayerStats(stats) {
        stats.walkSpeed *= 0.65;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'double_jump',
      number: 19,
      name: 'Double Jump',
      category: 'MOVEMENT',
      description: 'Grants +1 extra mid-air jump (Triple Jump!) for clutch off-stage recoveries!',
      conflictTags: ['#jump'],
    },
    {
      modifyPlayerStats(stats) {
        stats.maxAirJumps += 1;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'flappy_chaos',
      number: 20,
      name: 'Infinite Jumps',
      category: 'MOVEMENT',
      description: 'Unlimited mid-air jumps! Keep hopping across the sky to survive.',
      conflictTags: ['#jump'],
    },
    {
      modifyPlayerStats(stats) {
        stats.maxAirJumps = 99;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'grounded',
      number: 21,
      name: 'Grounded',
      category: 'MOVEMENT',
      description: 'Disables jumping completely! Rely on bounce pads, positioning, and nerves.',
      conflictTags: ['#jump'],
    },
    {
      modifyPlayerStats(stats) {
        stats.canJump = false;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'no_brakes',
      number: 22,
      name: 'No Brakes',
      category: 'MOVEMENT',
      description: 'You cannot stop running! Steer continuously or fly right off the map.',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.noBrakes = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'inverted_controls',
      number: 23,
      name: 'Inverted Controls',
      category: 'CHAOS',
      description: 'Left is right and up is down! Rewire your brain on the fly.',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.invertedControls = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'rapid_cooldowns',
      number: 24,
      name: 'Rapid Cooldowns',
      category: 'RULE',
      description: 'Mode abilities and mines recharge twice as fast (0.5× cooldown)!',
      conflictTags: ['#cooldown'],
    },
    {
      modifyPlayerStats(stats) {
        stats.cooldownMultiplier = 0.5;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'heavy_cooldowns',
      number: 25,
      name: 'Heavy Cooldowns',
      category: 'RULE',
      description: 'Mode abilities take 1.8× longer to recharge — make every shot count!',
      conflictTags: ['#cooldown'],
    },
    {
      modifyPlayerStats(stats) {
        stats.cooldownMultiplier = 1.8;
      },
    }
  ),

  // =========================================================================
  // COMBAT & TRICKS (7)
  // =========================================================================
  defineChaosCard(
    {
      id: 'jump_shockwave',
      number: 26,
      name: 'Jump Shockwave',
      category: 'COMBAT',
      description: 'Jumping emits a mini shockwave that nudges nearby rivals outward!',
      conflictTags: [],
    },
    {
      onPlayerJump(ctx, player) {
        const pos = player.getPosition();
        ctx.entities.spawnShockwave(pos.x, pos.y - 0.2, pos.z, 2.5, player.colorHex);
        for (const other of ctx.getAlivePlayers()) {
          if (other.id === player.id || other.movementLocked) continue;
          const op = other.getPosition();
          const dx = op.x - pos.x;
          const dz = op.z - pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 2.7 && d > 0.01) {
            other.addKnockback((dx / d) * 5.2, 2.4, (dz / d) * 5.2);
          }
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'dash_mines',
      number: 27,
      name: 'Dash Mines',
      category: 'COMBAT',
      description: 'Pressing Action drops an armed proximity mine behind you (zero dash; works in all modes!).',
      conflictTags: [],
    },
    {
      onPlayerAction(ctx, player) {
        if (player.movementLocked || player.mineCooldown > 0) return;
        const pos = player.getPosition();
        const yaw = player.getFacingYaw();
        const mx = pos.x - Math.sin(yaw) * 0.95;
        const mz = pos.z - Math.cos(yaw) * 0.95;
        ctx.entities.spawnMine(mx, Math.max(0.12, pos.y - 0.35), mz, player.id, 0.75);
        player.mineCooldown = 2.4;
        ctx.audio.playTick(false);
      },
    }
  ),

  defineChaosCard(
    {
      id: 'player_magnets',
      number: 28,
      name: 'Player Magnets',
      category: 'CHAOS',
      description: 'Players gently magnetize toward nearby rivals (strictly capped velocity).',
      conflictTags: ['#magnet'],
    },
    {
      onFixedUpdate(ctx) {
        const alive = ctx.getAlivePlayers().filter((p) => !p.movementLocked);
        for (let i = 0; i < alive.length; i++) {
          const a = alive[i];
          const pa = a.getPosition();
          let pullX = 0;
          let pullZ = 0;
          for (let j = 0; j < alive.length; j++) {
            if (i === j) continue;
            const pb = alive[j].getPosition();
            const dx = pb.x - pa.x;
            const dz = pb.z - pa.z;
            const d = Math.hypot(dx, dz);
            if (d > 1.1 && d < 8.5) {
              const w = (1 - d / 8.5) * 1.45;
              pullX += (dx / d) * w;
              pullZ += (dz / d) * w;
            }
          }
          if (pullX !== 0 || pullZ !== 0) {
            a.addExternalVelocityTarget(pullX, pullZ);
          }
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'repel_field',
      number: 29,
      name: 'Repel Field',
      category: 'CHAOS',
      description: 'A magnetic forcefield gently pushes nearby players away from one another.',
      conflictTags: ['#magnet'],
    },
    {
      onFixedUpdate(ctx) {
        const alive = ctx.getAlivePlayers().filter((p) => !p.movementLocked);
        for (let i = 0; i < alive.length; i++) {
          const a = alive[i];
          const pa = a.getPosition();
          let pushX = 0;
          let pushZ = 0;
          for (let j = 0; j < alive.length; j++) {
            if (i === j) continue;
            const pb = alive[j].getPosition();
            const dx = pa.x - pb.x;
            const dz = pa.z - pb.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.25 && d < 4.5) {
              const w = (1 - d / 4.5) * 1.55;
              pushX += (dx / d) * w;
              pushZ += (dz / d) * w;
            }
          }
          if (pushX !== 0 || pushZ !== 0) {
            a.addExternalVelocityTarget(pushX, pushZ);
          }
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'vampire_growth',
      number: 30,
      name: 'Vampire Growth',
      category: 'SIZE',
      description: 'Eliminating a rival grows your character +18% larger and heavier!',
      conflictTags: [],
    },
    {
      onPlayerEliminated(ctx, _victim, killerId) {
        if (killerId === null || killerId === undefined) return;
        const killer = ctx.getPlayer(killerId);
        if (killer && killer.alive) {
          killer.setScaleMultiplier(killer.scaleMultiplier * 1.18);
          killer.triggerSquash(-0.28);
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'bubble_shield',
      number: 31,
      name: 'Bubble Shield',
      category: 'COMBAT',
      description: 'Start every round with a one-hit Bubble Shield blocking lethal strikes & big blasts.',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.startBubbleShield = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'glass_cannon',
      number: 32,
      name: 'Glass Cannon',
      category: 'COMBAT',
      description: 'Deal 1.55× knockback to rivals — but take 1.55× knockback yourself!',
      conflictTags: [],
    },
    {
      modifyPlayerStats(stats) {
        stats.glassCannon = true;
        stats.knockbackDealtMultiplier *= 1.55;
      },
    }
  ),

  // =========================================================================
  // ARENA HAZARDS & CHAOS (5)
  // =========================================================================
  defineChaosCard(
    {
      id: 'minefield',
      number: 33,
      name: 'Minefield',
      category: 'HAZARD',
      description: 'Armed proximity mines periodically sprout across the arena floor!',
      conflictTags: [],
    },
    {
      onRoundStart(ctx, state) {
        state.timer = 2.2;
        // Drop 2 starter mines
        for (let i = 0; i < 2; i++) {
          const x = (Math.random() - 0.5) * 9.5;
          const z = (Math.random() - 0.5) * 9.5;
          const gy = ctx.arena.getSafeGroundHeightAt(x, z);
          if (gy > -20) ctx.entities.spawnMine(x, gy + 0.14, z, null, 1.0);
        }
      },
      onFixedUpdate(ctx, dt, state) {
        state.timer = (state.timer ?? 2.8) - dt;
        if (state.timer <= 0) {
          state.timer = 3.2;
          const x = (Math.random() - 0.5) * 11;
          const z = (Math.random() - 0.5) * 11;
          const gy = ctx.arena.getSafeGroundHeightAt(x, z);
          if (gy > -20) {
            ctx.entities.spawnMine(x, gy + 0.14, z, null, 0.9);
          }
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'falling_anvils',
      number: 34,
      name: 'Falling Anvils',
      category: 'HAZARD',
      description: 'Heavy cartoon iron anvils periodically drop from the sky onto telegraphed spots!',
      conflictTags: [],
    },
    {
      onRoundStart(_ctx, state) {
        state.timer = 2.0;
      },
      onFixedUpdate(ctx, dt, state) {
        state.timer = (state.timer ?? 2.4) - dt;
        if (state.timer <= 0) {
          state.timer = 2.3;
          const unlocked = ctx.getAlivePlayers().filter((p) => !p.movementLocked);
          let tx = (Math.random() - 0.5) * 11;
          let tz = (Math.random() - 0.5) * 11;
          if (unlocked.length > 0 && Math.random() < 0.6) {
            const tp = unlocked[Math.floor(Math.random() * unlocked.length)].getPosition();
            tx = tp.x + (Math.random() - 0.5) * 1.8;
            tz = tp.z + (Math.random() - 0.5) * 1.8;
          }
          ctx.entities.spawnAnvil(tx, tz, 1.25);
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'lightning_storm',
      number: 35,
      name: 'Lightning Storm',
      category: 'HAZARD',
      description: 'Sudden electric storm rings telegraph and zap players with sky lightning!',
      conflictTags: [],
    },
    {
      onRoundStart(_ctx, state) {
        state.timer = 2.2;
      },
      onFixedUpdate(ctx, dt, state) {
        state.timer = (state.timer ?? 2.5) - dt;
        if (state.timer <= 0) {
          state.timer = 2.6;
          const tx = (Math.random() - 0.5) * 11.5;
          const tz = (Math.random() - 0.5) * 11.5;
          ctx.entities.spawnLightning(tx, tz, 1.15);
        }
      },
    }
  ),

  defineChaosCard(
    {
      id: 'portal_edges',
      number: 36,
      name: 'Portal Edges',
      category: 'CHAOS',
      description: 'Glowing portal bands wrap players from one edge to the opposite side (holes & low knocks still kill!).',
      conflictTags: [],
    },
    {
      onRoundStart(ctx) {
        ctx.entities.setPortalEdgesVisible(true, ctx.arena.halfExtent + 0.65);
      },
      onFixedUpdate(ctx) {
        const limit = ctx.arena.halfExtent + 0.65;
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          const pos = p.getPosition();
          // Portal band active at play height (y >= -1.5m); low knocks or internal holes still eliminate!
          if (pos.y < -1.5) continue;
          let wrapped = false;
          let nx = pos.x;
          let nz = pos.z;
          if (pos.x > limit) {
            nx = -limit + 0.55;
            wrapped = true;
          } else if (pos.x < -limit) {
            nx = limit - 0.55;
            wrapped = true;
          }
          if (pos.z > limit) {
            nz = -limit + 0.55;
            wrapped = true;
          } else if (pos.z < -limit) {
            nz = limit - 0.55;
            wrapped = true;
          }
          if (wrapped) {
            p.setPosition(nx, Math.max(pos.y, 0.75), nz);
            ctx.audio.playPortal();
          }
        }
      },
      onRoundEnd(ctx) {
        ctx.entities.setPortalEdgesVisible(false, ctx.arena.halfExtent + 0.65);
      },
    }
  ),

  defineChaosCard(
    {
      id: 'mystery_crates',
      number: 37,
      name: 'Mystery Crates',
      category: 'CHAOS',
      description: 'Glowing Mystery Crates drop in — grab one for a surprise shield, shockwave, or leap boost!',
      conflictTags: [],
    },
    {
      onRoundStart(_ctx, state) {
        state.timer = 3.0;
      },
      onFixedUpdate(ctx, dt, state) {
        state.timer = (state.timer ?? 4.5) - dt;
        if (state.timer <= 0 && ctx.entities.countPickups('crate') < 2) {
          state.timer = 5.5;
          const x = (Math.random() - 0.5) * 10;
          const z = (Math.random() - 0.5) * 10;
          const gy = ctx.arena.getSafeGroundHeightAt(x, z);
          if (gy > -20) ctx.entities.spawnMysteryCrate(x, gy + 0.65, z);
        }
        for (const p of ctx.getAlivePlayers()) {
          if (p.movementLocked) continue;
          const pos = p.getPosition();
          if (ctx.entities.consumeNearestPickup('crate', pos.x, pos.y, pos.z, 1.25)) {
            const roll = Math.floor(Math.random() * 3);
            if (roll === 0) {
              p.bubbleShieldActive = true;
              ctx.audio.playShield();
              ctx.setBanner(`${p.name}: SHIELD`, '#00B4D8');
            } else if (roll === 1) {
              ctx.entities.spawnShockwave(pos.x, pos.y, pos.z, 4.2, 0xffbe0b);
              for (const other of ctx.getAlivePlayers()) {
                if (other.id === p.id || other.movementLocked) continue;
                const op = other.getPosition();
                const dx = op.x - pos.x;
                const dz = op.z - pos.z;
                const d = Math.hypot(dx, dz);
                if (d < 4.5 && d > 0.01) {
                  other.addKnockback((dx / d) * 10, 4.5, (dz / d) * 10);
                }
              }
              ctx.audio.playStomp();
              ctx.setBanner(`${p.name}: BLAST`, '#FFB703');
            } else {
              p.actionCooldown = 0;
              p.setVelocity(p.getVelocity().x, 11.5, p.getVelocity().z);
              ctx.audio.playBounce();
              ctx.setBanner(`${p.name}: BOOST`, '#2ED573');
            }
          }
        }
      },
    }
  ),

  // =========================================================================
  // VISUAL & CAMERA (3)
  // =========================================================================
  defineChaosCard(
    {
      id: 'stealth_sprint',
      number: 38,
      name: 'Stealth Sprint',
      category: 'VISUAL',
      description: 'Moving fast turns players invisible (body, eyes & hat), leaving only their ground shadow!',
      conflictTags: ['#stealth'],
    },
    {
      modifyPlayerStats(stats) {
        stats.stealthSprint = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'camo_freeze',
      number: 39,
      name: 'Camo Freeze',
      category: 'VISUAL',
      description: 'Stand still briefly to vanish completely — body, eyes, hat, and shadow!',
      conflictTags: ['#stealth'],
    },
    {
      modifyPlayerStats(stats) {
        stats.camoFreeze = true;
      },
    }
  ),

  defineChaosCard(
    {
      id: 'dizzy_camera',
      number: 40,
      name: 'Dizzy Camera',
      category: 'VISUAL',
      description: 'The diorama camera sways and wobbles gently throughout the entire round!',
      conflictTags: [],
    },
    {
      onRoundStart(ctx) {
        ctx.setCameraRollWobble(1.0);
      },
      onRoundEnd(ctx) {
        ctx.setCameraRollWobble(0);
      },
    }
  ),
];
