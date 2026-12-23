'use strict';
/* Each row is a camera position and a separate point for the gimbal to follow, in coast metres.
   Fifteen seconds between marks. The return leg meets the opening with the same velocity and aim. */
const FLIGHTS = {
  bay: {
    name: 'Crescent Bay flight', coast: 'Crescent bay', light: 'morning',
    marks: [
      [-8,67,-418,  92,10,-313],
      [71,43,-399,  80,3,-321],
      [117,32,-351,  81,2,-363],
      [78,33,-314,   78,1,-365],
      [-2,48,-226,   56,3,-343],
      [-61,68,-118,  23,4,-326],
      [-106,92,10,   8,5,-303],
      [-60,100,68,  -44,5,-261],
      [33,84,-30,  -69,3,-247],
      [85,70,-180, -28,3,-298],
      [69,72,-324,  37,3,-352],
      [-24,76,-424,  62,8,-320]
    ]
  },
  cliffs: {
    name: 'Sea Cliffs flight', coast: 'Sea cliffs', light: 'moody',
    marks: [
      [110,68,-240, -33,12,-100],
      [105,57,-175, -35,7,-73],
      [119,44,-108,  37,3,-61],
      [138,39,-42,   74,3,-15],
      [146,44,33,    52,5,8],
      [154,52,108,   48,6,96],
      [165,64,179,   83,4,188],
      [189,80,205,   84,5,173],
      [223,92,138,   45,7,72],
      [225,88,5,     -2,10,-35],
      [197,79,-142, -22,12,-118],
      [150,75,-252, -22,13,-155]
    ]
  },
  islands: {
    name: 'Rocky Island Channel flight', coast: 'Rocky island channel', light: 'late',
    marks: [
      [184,60,-231,  11,7,-21],
      [121,44,-172,  -3,6,-17],
      [63,30,-110,  -49,9,11],
      [14,27,-56,  -63,10,35],
      [1,31,8,   -52,10,57],
      [36,43,82,  -44,9,81],
      [93,63,138,   -24,7,131],
      [158,74,143,   64,4,109],
      [195,51,76,   105,4,66],
      [190,42,-10,   76,3,-41],
      [211,55,-147,   46,4,-55],
      [230,68,-243,   27,5,-66]
    ]
  },
  dunes: {
    name: 'Desert Dunes flight', coast: 'Desert dune coast', light: 'desert',
    marks: [
      [195,42,-270,  -60,15,-230],
      [165,34,-150,  -80,18,20],
      [112,30,-10,   -90,22,180],
      [80,40,120,    -110,22,300],
      [20,64,240,    -180,30,330],
      [-70,92,315,   -280,45,290],
      [-160,108,300, -300,45,130],
      [-200,104,200, -230,45,-10],
      [-180,92,90,   -130,30,-110],
      [-110,76,-20,  -20,14,-210],
      [0,60,-130,    -30,14,-320],
      [115,50,-225,  -80,15,-350]
    ]
  },
  river: {
    name: 'River Mouth flight', coast: 'River mouth', light: 'morning',
    marks: [
      [-150,70,-330,  -40,0,-20],
      [-60,60,-260,   20,0,10],
      [30,52,-190,    60,0,40],
      [120,48,-110,   80,0,60],
      [190,55,-10,    70,0,60],
      [210,62,110,    40,0,40],
      [140,70,210,   -60,0,20],
      [30,76,250,   -150,0,-40],
      [-100,80,200, -200,0,-90],
      [-230,84,80,  -160,0,-110],
      [-280,82,-80,  -90,0,-60],
      [-240,76,-240, -60,0,-40]
    ]
  },
  /* Thirteen marks, not twelve: the lap lasts 195 s, one whole tide on the flats (TECHLOG 92), so the water
     is at the same stage each time the drone passes the same place. */
  flats: {
    name: 'Tidal Flats flight', coast: 'Tidal flats', light: 'late',
    /* An uneven ring over the inner flats, 32 to 56 m up, always looking in across them: over the gullies'
       bends, past the heads of the creeks, with the islands and the bar on the horizon at times. The first
       route ran out over the inlet into the low sun and showed open water for a third of the lap. */
    marks: [
      [-1,55,91,   -146,0,200],
      [-107,55,223,   -282,0,253],
      [-242,45,287,   -414,0,230],
      [-387,35,323,   -516,0,186],
      [-542,32,278,   -593,0,91],
      [-628,40,127,   -587,0,-60],
      [-626,51,-39,   -508,0,-182],
      [-593,56,-193,   -429,0,-264],
      [-507,51,-338,   -328,0,-325],
      [-351,40,-389,   -195,0,-289],
      [-206,32,-323,   -113,0,-155],
      [-95,35,-222,   -91,0,-28],
      [-4,46,-86,   -87,0,84]
    ]
  }
};

function flightCamera(S, u) {
  const marks = FLIGHTS[S.flight].marks;
  const length = marks.length;
  const phase = (u - Math.floor(u)) * length;
  const i = Math.floor(phase), f = phase - i;
  const a = marks[(i + length - 1) % length], b = marks[i];
  const c = marks[(i + 1) % length], d = marks[(i + 2) % length];
  // One cubic through each pair of marks, with shared tangents on both sides of the join.
  const values = b.map((v, k) => v + .5*f*((c[k]-a[k]) +
    f*((2*a[k]-5*v+4*c[k]-d[k]) + f*(3*v-a[k]-3*c[k]+d[k]))));
  const ro = values.slice(0,3);
  const F = vnorm(values.slice(3).map((v,k) => v-ro[k]));
  const R = vnorm(vcross(F,[0,1,0]));
  return {ro,F,R,Up:vcross(R,F),tan:Math.tan(S.fov/2)};
}

function flightShot(id, L, light) {
  const route = Object.hasOwn(FLIGHTS,id) && FLIGHTS[id];
  if (!route || route.coast !== L.name) return null;
  const S = {flight:id,L,lightKey:light || route.light,kind:'angled',start:0,t:0,noise:11,
    dur:15*route.marks.length, fov:deg(54), steps:44, maxH:L.maxH, nearH:L.maxH};
  S.nearH = Math.max(...route.marks.map(p => maxGroundNear(L,p[0],p[2],380)+14));
  S.p0 = route.marks[0].slice(0,3);
  S.p1 = route.marks[1].slice(0,3);
  const cam = flightCamera(S,0);
  S.yaw0 = S.yaw1 = Math.atan2(cam.F[2],cam.F[0]);
  S.pitch = Math.asin(cam.F[1]);
  return S;
}

// Named playback modes retain their own coasts and scheduling.
function openingFlight() {
  if (TEST || STUDIO || MARSH_FLOAT_MODE || PELICAN_MODE || LIVE.on || LIVE.clock || state.favOnly ||
      ['only','allcoasts','coast','recipe','reel','preset','fall','slideshow'].some(k => Q.has(k))) return null;
  const id = Q.get('flight') || 'bay';
  return Object.hasOwn(FLIGHTS,id) ? id : null;
}

function flightURL(id) {
  const u = new URL(location.href);
  u.search = '';
  u.searchParams.set(id?'flight':'slideshow',id||'1');
  if (CALM) u.searchParams.set('calm','1');
  if (SOUND.on) u.searchParams.set('sound','1');
  return u.href;
}
