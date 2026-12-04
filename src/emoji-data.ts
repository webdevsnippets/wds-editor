// A compact set of common emoji (Unicode 13 and older, shown by every current system font).
// Format per category: "emoji keywords;emoji keywords;..." (English keywords, used by the search box).

export const EMOJI_CATEGORIES = ['smileys', 'people', 'animals', 'food', 'travel', 'activities', 'objects', 'symbols'] as const;
export type EmojiCategory = (typeof EMOJI_CATEGORIES)[number];

const DATA: Record<EmojiCategory, string> = {
  smileys:
    '😀 grinning smile happy;😃 smiley happy joy;😄 smile happy laugh;😁 grin beaming;😆 laughing satisfied;😅 sweat smile;🤣 rofl rolling laughing;😂 joy tears laugh;🙂 slightly smiling;🙃 upside down;😉 wink;😊 blush smile;😇 innocent halo angel;🥰 love hearts;😍 heart eyes love;🤩 star struck;😘 kiss blow;😋 yum tasty;😛 tongue;😜 wink tongue crazy;🤪 zany crazy;🤑 money;🤗 hug hugging;🤭 oops hand mouth;🤫 shush quiet;🤔 thinking hmm;🤐 zipper mouth;😐 neutral;😑 expressionless;😶 no mouth;😏 smirk;😒 unamused;🙄 eye roll;😬 grimace;😌 relieved;😔 pensive sad;😪 sleepy;😴 sleeping;😷 mask sick;🤒 thermometer sick;🤕 bandage hurt;🤢 nauseated;🤮 vomit;🥵 hot;🥶 cold freezing;😵 dizzy;🤯 mind blown exploding;🤠 cowboy;🥳 party celebrate;😎 cool sunglasses;🤓 nerd;🧐 monocle;😕 confused;😟 worried;🙁 frown;😮 open mouth surprised;😲 astonished;😳 flushed;🥺 pleading;😢 cry sad tear;😭 sob crying;😱 scream fear;😖 confounded;😞 disappointed;😓 sweat;😩 weary;😫 tired;🥱 yawn;😤 triumph huff;😡 angry rage;😠 angry mad;🤬 cursing;😈 devil smiling;💀 skull dead;💩 poop;🤡 clown;👻 ghost;👽 alien;🤖 robot',
  people:
    '👋 wave hello bye;🤚 raised back hand;✋ raised hand stop;🖖 vulcan;👌 ok perfect;🤏 pinch small;✌️ victory peace;🤞 crossed fingers luck;🤟 love you;🤘 rock horns;🤙 call me;👈 left point;👉 right point;👆 up point;👇 down point;☝️ index up;👍 thumbs up like yes;👎 thumbs down dislike no;✊ fist;👊 punch;👏 clap applause;🙌 raised hands hooray;👐 open hands;🤲 palms up;🤝 handshake deal;🙏 pray thanks please;✍️ writing;💪 muscle strong;🧠 brain;👀 eyes look;👁️ eye;👅 tongue;👄 lips mouth;👶 baby;🧒 child;👦 boy;👧 girl;🧑 person;👨 man;👩 woman;🧓 older;👴 old man;👵 old woman;🙋 raising hand;🙅 no gesture;🙆 ok gesture;🤷 shrug;🤦 facepalm;🙇 bow;💁 tipping hand;👮 police;👷 construction worker;💂 guard;🕵️ detective;👩‍⚕️ doctor health;👩‍🎓 student graduate;👩‍🏫 teacher;👩‍💻 developer coder technologist;👨‍💻 developer coder;👩‍🍳 cook chef;👩‍🔧 mechanic;👩‍🎨 artist;👩‍🚀 astronaut;🦸 superhero;🧙 mage wizard;🏃 running;🚶 walking;💃 dancing;🕺 dance man;👪 family;💑 couple heart',
  animals:
    '🐶 dog puppy;🐱 cat kitten;🐭 mouse;🐹 hamster;🐰 rabbit bunny;🦊 fox;🐻 bear;🐼 panda;🐨 koala;🐯 tiger;🦁 lion;🐮 cow;🐷 pig;🐸 frog;🐵 monkey;🙈 see no evil;🐔 chicken;🐧 penguin;🐦 bird;🐤 chick;🦆 duck;🦅 eagle;🦉 owl;🦇 bat;🐺 wolf;🐴 horse;🦄 unicorn;🐝 bee honeybee;🐛 bug;🦋 butterfly;🐌 snail;🐞 ladybug;🐢 turtle;🐍 snake;🦎 lizard;🐙 octopus;🦀 crab;🐠 tropical fish;🐟 fish;🐬 dolphin;🐳 whale;🦈 shark;🐊 crocodile;🐘 elephant;🦒 giraffe;🐪 camel;🐄 cow;🐑 sheep;🐐 goat;🐕 dog;🐈 cat;🌵 cactus;🎄 christmas tree;🌲 evergreen tree;🌳 tree;🌴 palm tree;🌱 seedling plant;🌿 herb;🍀 clover luck;🍁 maple leaf autumn;🍂 fallen leaves;🍄 mushroom;💐 bouquet flowers;🌷 tulip;🌹 rose;🌻 sunflower;🌼 blossom;🌸 cherry blossom;🌞 sun face;🌙 moon;⭐ star;🌟 glowing star;✨ sparkles;⚡ lightning zap;🔥 fire hot;🌈 rainbow;☀️ sun sunny;⛅ cloud sun;☁️ cloud;🌧️ rain;⛄ snowman;❄️ snowflake;💧 droplet water;🌊 wave ocean',
  food:
    '🍏 green apple;🍎 apple red;🍐 pear;🍊 orange tangerine;🍋 lemon;🍌 banana;🍉 watermelon;🍇 grapes;🍓 strawberry;🍒 cherries;🍑 peach;🥭 mango;🍍 pineapple;🥥 coconut;🥝 kiwi;🍅 tomato;🍆 eggplant;🥑 avocado;🥦 broccoli;🥕 carrot;🌽 corn;🌶️ hot pepper chili;🥒 cucumber;🥔 potato;🧄 garlic;🧅 onion;🥐 croissant;🍞 bread;🥖 baguette;🥨 pretzel;🧀 cheese;🥚 egg;🍳 cooking fried egg;🥞 pancakes;🥓 bacon;🍗 poultry leg chicken;🍖 meat;🌭 hot dog;🍔 hamburger burger;🍟 fries;🍕 pizza;🥪 sandwich;🌮 taco;🌯 burrito;🥗 salad;🍝 spaghetti pasta;🍜 ramen noodles;🍲 stew pot;🍛 curry;🍣 sushi;🍱 bento;🥟 dumpling;🍤 shrimp;🍚 rice;🍙 rice ball;🍦 ice cream soft;🍨 ice cream;🍩 doughnut donut;🍪 cookie;🎂 birthday cake;🍰 cake shortcake;🧁 cupcake;🍫 chocolate;🍬 candy;🍭 lollipop;🍯 honey;☕ coffee tea hot;🍵 tea;🥤 cup straw drink;🧃 juice box;🍺 beer;🍻 cheers beers;🥂 champagne toast;🍷 wine;🍸 cocktail;🍹 tropical drink;🍾 bottle popping;🥛 milk;💧 water',
  travel:
    '🚗 car automobile;🚕 taxi;🚙 suv;🚌 bus;🏎️ race car;🚓 police car;🚑 ambulance;🚒 fire engine;🚚 truck delivery;🚜 tractor;🛴 scooter;🚲 bicycle bike;🏍️ motorcycle;🚨 siren;🚃 tram;🚄 train fast;🚆 train;🚇 metro subway;✈️ airplane plane flight;🛫 departure;🛬 arrival;🚀 rocket launch;🛸 ufo;🚁 helicopter;⛵ sailboat;🚤 speedboat;🚢 ship;⚓ anchor;⛽ fuel gas;🚧 construction;🚦 traffic light;🗺️ map world;🧭 compass;🏔️ mountain snow;⛰️ mountain;🌋 volcano;🏕️ camping;🏖️ beach;🏜️ desert;🏝️ island;🏟️ stadium;🏛️ classical building;🏗️ construction building;🏠 house home;🏡 house garden;🏢 office building;🏥 hospital;🏦 bank;🏨 hotel;🏪 store shop;🏫 school;🏭 factory;🏰 castle;🗼 tower tokyo;🗽 statue liberty;⛪ church;🕌 mosque;🛕 temple;🕍 synagogue;⛲ fountain;⛺ tent;🌁 foggy;🌃 night city;🏙️ cityscape;🌅 sunrise;🌄 sunrise mountains;🌇 sunset city;🌉 bridge night;🎡 ferris wheel;🎢 roller coaster;🌍 earth globe europe africa;🌎 earth globe americas;🌏 earth globe asia;⌛ hourglass;⏰ alarm clock;🕐 clock time',
  activities:
    '⚽ soccer football;🏀 basketball;🏈 american football;⚾ baseball;🎾 tennis;🏐 volleyball;🏉 rugby;🎱 billiards pool;🏓 ping pong;🏸 badminton;🥅 goal net;🏒 hockey;⛳ golf;🏹 bow arrow;🎣 fishing;🥊 boxing;🥋 martial arts;⛸️ ice skate;🎿 ski;🏂 snowboard;🏋️ weight lifting gym;🤸 cartwheel;🧘 yoga;🏄 surfing;🏊 swimming;🚴 cycling;🏆 trophy winner;🥇 gold medal first;🥈 silver medal second;🥉 bronze medal third;🏅 medal;🎖️ military medal;🎗️ ribbon;🎫 ticket;🎟️ admission tickets;🎪 circus;🎭 theater arts;🎨 art palette;🎬 clapper movie film;🎤 microphone sing;🎧 headphones music;🎼 score music;🎹 piano keyboard;🥁 drum;🎷 saxophone;🎺 trumpet;🎸 guitar;🎻 violin;🎲 dice game;♟️ chess;🎯 target bullseye dart;🎳 bowling;🎮 video game controller;🕹️ joystick;🧩 puzzle jigsaw;🎉 party popper tada celebrate;🎊 confetti;🎈 balloon;🎁 gift present;🎀 ribbon bow;🎃 jack o lantern halloween;🎆 fireworks;🎇 sparkler;🧨 firecracker',
  objects:
    '⌚ watch;📱 phone mobile;💻 laptop computer;⌨️ keyboard;🖥️ desktop computer;🖨️ printer;🖱️ mouse computer;💾 floppy save;💿 cd disc;📷 camera photo;📸 camera flash;📹 video camera;🎥 movie camera;📺 television tv;📻 radio;🔋 battery;🔌 plug electric;💡 light bulb idea;🔦 flashlight;🕯️ candle;🧯 fire extinguisher;💸 money wings;💵 dollar banknote;💰 money bag;💳 credit card;💎 gem diamond;⚖️ scale balance;🔧 wrench tool;🔨 hammer;🛠️ tools;⚙️ gear settings;🔩 nut bolt;🧲 magnet;🔫 water pistol;💣 bomb;🔪 knife;🛡️ shield;🔮 crystal ball;💊 pill medicine;💉 syringe vaccine;🧬 dna;🔬 microscope science;🔭 telescope;🧹 broom;🧺 basket;🧻 toilet paper;🛒 shopping cart;🎁 present;📦 package box;📫 mailbox;📮 postbox;✉️ envelope mail;📧 email e-mail;📨 incoming envelope;📝 memo note write;📄 page document;📃 page curl;📑 bookmark tabs;📊 bar chart;📈 chart increasing up;📉 chart decreasing down;📅 calendar date;📆 tear-off calendar;🗓️ spiral calendar;📋 clipboard;📁 folder;📂 open folder;🗂️ dividers;📌 pushpin pin;📍 round pushpin location;📎 paperclip attachment;✂️ scissors cut;🖊️ pen;✏️ pencil;🖍️ crayon;📏 ruler;🔍 search magnifying;🔒 locked lock;🔓 unlocked;🔑 key;🗝️ old key;🚪 door;🛏️ bed;🛋️ couch;🪑 chair;🚿 shower;🛁 bathtub;📚 books library;📖 open book read;🔖 bookmark;🏷️ label tag;📰 newspaper news;🗞️ rolled newspaper;🔔 bell notification;📣 megaphone announce;📢 loudspeaker',
  symbols:
    '❤️ red heart love;🧡 orange heart;💛 yellow heart;💚 green heart;💙 blue heart;💜 purple heart;🖤 black heart;🤍 white heart;🤎 brown heart;💔 broken heart;❣️ heart exclamation;💕 two hearts;💖 sparkling heart;💯 hundred perfect;💢 anger;💥 collision boom;💫 dizzy;💦 sweat drops;💨 dash;💬 speech bubble comment;💭 thought bubble;💤 zzz sleep;✅ check mark done yes;☑️ check box;✔️ check;❌ cross no wrong;❎ cross mark;➕ plus add;➖ minus;➗ divide;✖️ multiply;❓ question;❔ white question;❗ exclamation important;❕ white exclamation;‼️ double exclamation;⁉️ interrobang;⚠️ warning caution;🚫 prohibited forbidden;⛔ no entry;🔞 eighteen adult;♻️ recycle;🔰 beginner;✳️ eight spoked asterisk;❇️ sparkle;©️ copyright;®️ registered;™️ trademark;🔝 top;🆕 new;🆓 free;🆗 ok button;🆒 cool button;🆙 up button;🔴 red circle;🟠 orange circle;🟡 yellow circle;🟢 green circle;🔵 blue circle;🟣 purple circle;⚫ black circle;⚪ white circle;🟥 red square;🟩 green square;🟦 blue square;⬛ black square;⬜ white square;🔶 orange diamond;🔷 blue diamond;▶️ play;⏸️ pause;⏹️ stop;⏺️ record;⏭️ next track;⏮️ previous track;🔀 shuffle;🔁 repeat;🔄 refresh arrows;⬆️ up arrow;⬇️ down arrow;⬅️ left arrow;➡️ right arrow;↗️ up right arrow;↘️ down right arrow;↩️ return back;🔙 back;🔜 soon;💲 dollar sign;💱 currency exchange;#️⃣ hash number;*️⃣ asterisk;0️⃣ zero;1️⃣ one;2️⃣ two;3️⃣ three;🔟 ten;🏳️ white flag;🏴 black flag;🏁 checkered flag finish;🚩 triangular flag;🏳️‍🌈 rainbow flag pride;🇺🇳 united nations'
};

export interface EmojiItem {
  emoji: string;
  keywords: string;
}

let cache: Record<EmojiCategory, EmojiItem[]> | null = null;

export function emojiData(): Record<EmojiCategory, EmojiItem[]> {
  if (cache) return cache;
  cache = {} as Record<EmojiCategory, EmojiItem[]>;
  for (const category of EMOJI_CATEGORIES) {
    cache[category] = DATA[category].split(';').map((entry) => {
      const space = entry.indexOf(' ');
      return { emoji: entry.slice(0, space), keywords: entry.slice(space + 1) };
    });
  }
  return cache;
}

/** Emoji whose keywords start with every word of the query ("heart red" finds ❤️). */
export function searchEmoji(query: string, limit = 64): EmojiItem[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const seen = new Set<string>();
  const out: EmojiItem[] = [];
  for (const list of Object.values(emojiData())) {
    for (const item of list) {
      if (seen.has(item.emoji)) continue;
      const keys = item.keywords.split(' ');
      if (words.every((w) => keys.some((k) => k.startsWith(w)))) {
        seen.add(item.emoji);
        out.push(item);
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}
