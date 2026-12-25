/**
 * Genres for releases and catalogue transfers. Genres of the Zvonko Digital release form, in its order, each with its subgenres (read from the form
 * on 2026-12-25). An empty list: Zvonko has no subgenres there.
 */
export const GENRE_TREE: Record<string, readonly string[]> = {
  Alternative: [
    "Adult Alternative", "Alternative Metal", "Alternative Rock", "Chinese Alt", "College Rock", "Egyptian Tarab", "EMO", "Emo rap", "Goth Rock",
    "Grunge", "Hardcore punk", "Indie Egyptian", "Indie Levant", "Indie Maghreb", "Indie Pop", "Indie Rock", "Iraqi Tarab", "Khaleeji Tarab",
    "Korean Indie", "Metalcore", "New Wave", "Pop Punk", "Post-hardcore", "Punk", "Rap metal"
  ],
  Anime: [],
  Arabic: [
    "Arabic Pop", "Dabke", "Islamic", "Khaleeji", "Levant", "Maghreb Rai", "North African"
  ],
  Armenian: [],
  Blues: [
    "Acoustic Blues", "Chicago Blues", "Classic Blues", "Contemporary Blues", "Country Blues", "Delta Blues", "Electric Blues"
  ],
  Brazilian: [
    "Axé", "Baile Funk", "Bossa Nova", "Choro", "Forró", "Frevo", "MPB", "Pagode", "Samba", "Sertanejo"
  ],
  "Children's Music": [
    "Fairytales", "Lullabies", "Sing-Along", "Stories"
  ],
  Chinese: [
    "Chinese Classical", "Chinese Flute", "Chinese Opera", "Chinese Orchestral", "Chinese Regional Folk", "Chinese Strings", "Taiwanese Folk",
    "Tibetan Native Music"
  ],
  "Christian & Gospel": [
    "CCM", "Christian Metal", "Christian Pop", "Christian Rap", "Christian Rock", "Classic Christian", "Contemporary Gospel", "Gospel",
    "Praise & Worship", "Southern Gospel", "Traditional Gospel"
  ],
  Classical: [
    "Art Song", "Avant-Garde", "Baroque Era", "Brass & Woodwinds", "Cantata", "Cello", "Chamber Music", "Chant", "Choral", "Classical Crossover",
    "Classical Electronic", "Classical Era", "Contemporary Era", "Guitar", "Impressionist", "Medieval Era", "Minimalism", "Modern Era", "Opera",
    "Oratorio", "Orchestral", "Percussion", "Piano", "Renaissance", "Romantic Era", "Sacred", "Solo Instrumental", "Violin"
  ],
  Comedy: [
    "Novelty", "Standup Comedy"
  ],
  Country: [
    "Alternative Country", "Americana", "Bluegrass", "Contemporary Bluegrass", "Contemporary Country", "Country Gospel", "Honky Tonk", "Outlaw Country",
    "Thai Country", "Traditional Bluegrass", "Traditional Country", "Urban Cowboy"
  ],
  Cuban: [
    "Bolero", "Chachacha", "Guajira", "Guaracha", "Mambo", "Son", "Timba"
  ],
  Dance: [
    "Breakbeat", "EDM", "Garage", "Hardcore", "House", "Jungle/Drum'n'bass", "Maghreb Dance", "Phonk/Fonk", "Tech House", "Techno", "Trance"
  ],
  Disney: [],
  "Easy Listening": [
    "Lounge", "Swing"
  ],
  Electronic: [
    "Ambient", "Bass", "Downtempo", "Dubstep", "Electro-Cha'abi", "Electronica", "IDM/Experimental", "Industrial", "Levant Electronic",
    "Maghreb Electronic"
  ],
  Enka: [],
  "Fitness & Workout": [],
  Folk: [
    "Iraqi Folk", "Khaleeji Folk"
  ],
  "French Pop": [],
  "German Folk": [],
  "German Pop": [],
  "Hip Hop/Rap": [
    "Alternative Rap", "Chillhop", "Chinese Hip-Hop", "Dirty South", "East Coast Rap", "Egyptian Hip-Hop", "Gangsta Rap", "Hardcore Rap", "Hip-Hop",
    "Khaleeji Hip-Hop", "Korean Hip-Hop", "Latin Rap", "Levant Hip-Hop", "Lofi Hip Hop", "Maghreb Hip-Hop", "Old School Rap", "Rap", "Russian Hip-Hop",
    "UK Hip Hop", "Underground Rap", "West Coast Rap"
  ],
  Holiday: [
    "Chanukah", "Christmas", "Christmas: Children's", "Christmas: Classic", "Christmas: Classical", "Christmas: Jazz", "Christmas: Modern",
    "Christmas: Pop", "Christmas: R&B", "Christmas: Religious", "Christmas: Rock", "Easter", "Halloween", "Thanksgiving"
  ],
  Indian: [
    "Bollywood", "Devotional & Spiritual", "Ghazals", "Indian Classical", "Indian Folk", "Indian Pop", "Punjabi Pop", "Rabindra Sangeet",
    "Regional Indian", "Sufi", "Tamil", "Telugu"
  ],
  Inspirational: [],
  Instrumental: [],
  Jazz: [
    "Avant-Garde Jazz", "Bebop", "Big Band", "Contemporary Jazz", "Cool", "Crossover Jazz", "Dixieland", "Fusion", "Hard Bop", "Latin Jazz",
    "Mainstream Jazz", "Ragtime", "Smooth Jazz", "Trad Jazz", "Vocal Jazz"
  ],
  "J-Pop": [],
  Karaoke: [],
  Kayokyoku: [],
  Korean: [
    "Korean Traditional"
  ],
  Latin: [
    "Alternative & Rock in Spanish", "Baladas y Boleros", "Contemporary Latin", "Latin Jazz", "Latin Urban", "Pop in Spanish", "Raices",
    "Regional Mexicano", "Salsa y Tropical"
  ],
  "Marching Bands": [],
  "New Age": [
    "Healing", "Meditation", "Nature", "Relaxation", "Travel", "Yoga"
  ],
  Pop: [
    "Adult Contemporary", "BritPop", "Cantopop", "Egyptian Pop", "Hyperpop", "Indo Pop", "Iraqi Pop", "Khaleeji Pop", "Korean Folk-Pop", "K-Pop",
    "Levant Pop", "Maghreb Pop", "Malaysian Pop", "Mandopop", "Manilla Sound", "Oldies", "Original Pilipino Music", "Pinoy Pop", "Pop/Rock",
    "Russian Pop", "Soft Rock", "Tai-Pop", "Teen Pop", "Thai Pop"
  ],
  "R&B/Soul": [
    "Contemporary R&B", "Disco", "Doo Wop", "Funk", "Motown", "Neo-Soul", "Soul"
  ],
  Reggae: [
    "Dub", "Lovers Rock", "Modern Dancehall", "Roots Reggae", "Ska"
  ],
  Rock: [
    "American Trad Rock", "Arena Rock", "Blues-Rock", "British Invasion", "Chinese Rock", "Death Metal/Black Metal", "Epic Rock", "Glam Rock",
    "Hair Metal", "Hard Rock", "Heavy Metal", "Jam Bands", "Korean Rock", "Metal", "Nu metal", "Power Metal", "Progressive metal", "Prog-Rock/Art Rock",
    "Psychedelic", "Rockabilly", "Rock & Roll", "Roots Rock", "Russian Rock", "Singer/Songwriter", "Southern Rock", "Surf", "Tex-Mex"
  ],
  Russian: [
    "Russian Bard", "Russian Chanson", "Russian Romance"
  ],
  "Singer/Songwriter": [
    "Alternative Folk", "Contemporary Folk", "Contemporary Singer/Songwriter", "Folk-Rock", "New Acoustic", "Traditional Folk"
  ],
  Soundtrack: [
    "Foreign Cinema", "Musicals", "Original Score", "Sound Effects", "Soundtrack", "TV Soundtrack", "Video Game"
  ],
  "Spoken Word": [],
  Vocal: [
    "Standards", "Traditional Pop", "Trot", "Vocal Pop"
  ],
  World: [
    "Africa", "Afrikaans", "Afro-Beat", "Afro-Pop", "Arabesque", "Asia", "Australia", "Azerbaijani", "Cajun", "Calypso", "Caribbean", "Caucasian",
    "Celtic", "Celtic Folk", "Contemporary Celtic", "Dangdut", "Dini", "Europe", "Fado", "Farsi", "Flamenco", "France", "Georgian", "Halk", "Hawaii",
    "Iberia", "Indonesian Religious", "Israeli", "Japan", "Klezmer", "North America", "Polka", "Russian", "Sanat", "Soca", "South Africa",
    "South America", "Tango", "Tatar", "Traditional Celtic", "Turkish", "Worldbeat", "Zydeco"
  ]
};

export const GENRES = Object.keys(GENRE_TREE);

/** null — not one of the genres above (typed by hand or came from a sheet): its subgenre is free text. */
export function subgenresOf(genre: string): readonly string[] | null {
  return Object.entries(GENRE_TREE).find(([name]) => name.toLowerCase() === genre.trim().toLowerCase())?.[1] ?? null;
}

/** Genres of our earlier short list: what to set for them in the distributor's form. */
const FORMER_GENRES: Record<string, readonly [genre: string, subgenre?: string]> = {
  "Hip-Hop": ["Hip Hop/Rap", "Hip-Hop"],
  "R&B": ["R&B/Soul", "Contemporary R&B"],
  EDM: ["Dance", "EDM"],
  House: ["Dance", "House"],
  Techno: ["Dance", "Techno"],
  Trance: ["Dance", "Trance"],
  "K-Pop": ["Pop", "K-Pop"],
  Indie: ["Alternative"],
  Metal: ["Rock", "Metal"],
  Punk: ["Alternative", "Punk"],
  Soul: ["R&B/Soul", "Soul"],
  Funk: ["R&B/Soul", "Funk"],
  Ambient: ["Electronic", "Ambient"],
  "Lo-Fi": ["Hip Hop/Rap", "Lofi Hip Hop"],
  "Drum & Bass": ["Dance", "Jungle/Drum'n'bass"],
  Dubstep: ["Electronic", "Dubstep"],
  Trap: ["Hip Hop/Rap"],
  Phonk: ["Dance", "Phonk/Fonk"],
  Hyperpop: ["Pop", "Hyperpop"],
  Synthwave: ["Electronic"]
};

export function formerGenre(genre: string): { genre: string; subgenre: string } | null {
  const found = FORMER_GENRES[genre.trim()];
  return found ? { genre: found[0], subgenre: found[1] ?? "" } : null;
}

/** The genre has subgenres to pick from and none is picked yet. */
export function needsSubgenre(genre: string, subgenre: string): boolean {
  return !subgenre.trim() && (subgenresOf(genre)?.length ?? 0) > 0;
}

/** The list for a select; a value saved before the list changed stays in it, so nothing looks lost. */
export function withSaved(list: readonly string[], saved: string): string[] {
  return saved.trim() && !list.includes(saved) ? [saved, ...list] : [...list];
}
