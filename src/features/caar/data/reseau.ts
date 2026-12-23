/* Réseau CAAR actualisé (fichier « Réseau actualisé Novembre 2026 », complété du fichier de mars : aucune agence n'est retirée) : agences directes (AGD) et agents généraux agréés (AGA) de chaque succursale.
   La succursale vient du titre de chaque onglet du fichier (200 Chéraga, 300 Annaba, 400 Oran, 500 Constantine, 600 Bouzaréah). */

/** Succursale CAAR (clé majuscule, sans accent). */
export type ReseauSucc = "CHERAGA" | "ANNABA" | "ORAN" | "CONSTANTINE" | "BOUZAREAH";

/** Type de point de vente : agence directe ou agent général agréé. */
export type ReseauType = "AGD" | "AGA";

/** Agence du réseau. */
export interface ReseauAgence {
  code: string;
  succ: ReseauSucc;
  type: ReseauType;
  directeur: string;
  adresse: string;
  wilaya: string;
  /** Agence retirée du réseau à la main : elle n'est plus reconnue par le contrôle des fichiers. */
  retire?: boolean;
}

const RAW: ReadonlyArray<readonly [string, ReseauSucc, ReseauType, string, string, string]> = [
  ["203", "CHERAGA", "AGD", "BOULANACER SOUMIA", "23,RUE MOHAMED BELOUIZDED ALGER", "Alger"],
  ["205", "CHERAGA", "AGD", "LADLI NADIA (P/I)", "BOULEVARD DES FRERES BEL HADJ NOUVELLE VILLE TIZI OUZOU", "Tizi-Ouzou"],
  ["206", "CHERAGA", "AGD", "HASSANI LAID", "Bt N° 11 et 12,BD de la Révolution,Quartier Séghir-Béjaia", "Béjaïa"],
  ["206-1", "CHERAGA", "AGD", "HASSANI LAID", "Site Irfi OUZELAGUEN -Béjaia", "Béjaïa"],
  ["208", "CHERAGA", "AGD", "CHETTI Sid AHMED", "BP 24,SIDI ABBAZ-GHARDAIA", "Ghardaia"],
  ["208-1", "CHERAGA", "AGD", "CHETTI Sid AHMED", "Cité BATHA MATLILI CHEZ BENHAMOUDA - GHARDAIA", "Ghardaia"],
  ["210", "CHERAGA", "AGD", "LAOUACHRA NACER", "Cité Serbat batiment A9 Garidi,Kouba-Alger", "Alger"],
  ["212", "CHERAGA", "AGD", "ARFI NADJET", "Cité 2004 logts,Bt 43 A et B,Baraki-Alger", "Alger"],
  ["212-1", "CHERAGA", "AGD", "ARFI NADJET", "Site de Sonatrach TRC Sidi Arzine BERAKI ALGER", "Alger"],
  ["213", "CHERAGA", "AGD", "BLAIADI FOUZIA", "Rue Bachir Aoun,Brossette,Hussein dey-Alger", "Alger"],
  ["214", "CHERAGA", "AGD", "KADI KARIMA", "Rue du 24 Février (EX Silice),Ouargla", "Ouargla"],
  ["215", "CHERAGA", "AGD", "SAADI DJAFFER", "Cité des 39logts,Route Natioale N°5,BP 127,Lakhdaria-Bouira", "Bouira"],
  ["216", "CHERAGA", "AGD", "ZAIDI ABDSALEM", "Centre d'Affaire Big Centre Boulevard Krim Belkacem Bejaia", "Béjaïa"],
  ["219", "CHERAGA", "AGD", "REZGUI BACHIR", "Cité Chaabani N° 01,BP 548,Hassi Messaoud,Ouargla", "Ouargla"],
  ["223", "CHERAGA", "AGD", "BELLABAD EL HADI", "Axe des Finances,Bouira", "Bouira"],
  ["223-1", "CHERAGA", "AGD", "BELLABAD EL HADI", "Bouira Ville marché", "Bouira"],
  ["226", "CHERAGA", "AGD", "METREF MOURAD", "31,Avenue du 1er Novembre,Rouiba,Alger", "Alger"],
  ["228", "CHERAGA", "AGD", "GUENDOUZ NASSIMA", "Route du Lycée,Larbaa Nath Irathen,Tizi Ouzou", "Tizi-Ouzou"],
  ["229", "CHERAGA", "AGD", "ARIBI SARA", "Entree ESPLANADE N°14,Centre Commercial et des affaires EL QODS Cheraga-Alger", "Alger"],
  ["230", "CHERAGA", "AGD", "OUDINA NESREDINE", "Cité EPLF 1408/2038 logts,N°67 Bab Ezzouar,Alger", "Alger"],
  ["230-1", "CHERAGA", "AGD", "OUDINA NESREDINE", "Direction commerciale SAFEX palais des expositions pains maritime ALGER", "Alger"],
  ["231", "CHERAGA", "AGD", "ABDERAHIM ANISSA (P/I)", "Centre Commercial Oued Tatareg,locaux 2 & 3,Boumerdes", "Boumerdès"],
  ["231-1", "CHERAGA", "AGD", "ABDERAHIM ANISSA (P/I)", "Rue Akroum Abdelkader,Bordj MENAIEL", "Boumerdès"],
  ["231-2", "CHERAGA", "AGD", "ABDERAHIM ANISSA (P/I)", "24,cité Ali Mazari,Route Nationale ,Sorbro les Jardins,Dellys", "Boumerdès"],
  ["232", "CHERAGA", "AGD", "TEBBIB HANA", "02,Rue des Freres Djelli,Boumati,EL Harrach,Alger", "Alger"],
  ["233", "CHERAGA", "AGD", "KACI ALDJIA", "Cité 1516 logts,Bt D6,Ain elmalha Ain Naadja Alger", "Alger"],
  ["234", "CHERAGA", "AGD", "IDJEMARENE SARA", "Cité 300logts,AADL,Azzazga Tizi Ouzou", "Tizi-Ouzou"],
  ["701", "CHERAGA", "AGA", "LESLOUS Mansour", "27,Bd Victor Hugo- ALGER", "Alger"],
  ["705", "CHERAGA", "AGA", "OUAMER Mohand Oulmouloud", "Coopérative EL Wifak N°02 Hassi Messaoud", "Ouargla"],
  ["711", "CHERAGA", "AGA", "DJAADOUNE Abderrahmane", "Cité du lycée Abdelmoumene,Rouiba -Alger", "Alger"],
  ["712", "CHERAGA", "AGA", "MORSLI Seif EL Islam", "31, Rue du Capitaine Menani-Alger", "Alger"],
  ["718", "CHERAGA", "AGA", "BELKADI Raouf", "53,Rue Didouche Mourad-Alger", "Alger"],
  ["739", "CHERAGA", "AGA", "MEDJBOUR Idir", "Tours Villa,Rue des Freres Slimani-Tizi Ouzou", "Tizi-Ouzou"],
  ["743", "CHERAGA", "AGA", "MERZOUK Amine", "BP 484,Villa A1,Promotion EPLF Faubourg des Jardins-Bordj Arréridj", "Bordj-Bou-Arreridj"],
  ["758", "CHERAGA", "AGA", "TALEB Mohamed", "12,Boulevard Bouaouina-Béjaia", "Béjaïa"],
  ["765", "CHERAGA", "AGA", "AZROUG Med Amine", "Cité el Djoorf-Bat 57 CN°02 Bab Ezzouar-Alger", "Alger"],
  ["768", "CHERAGA", "AGA", "BOUMRAR Leila", "Rue kasri Ahmed ilot Central N°39 DRAA BENKHADDA TIZI OUZOU", "Tizi-Ouzou"],
  ["774", "CHERAGA", "AGA", "ACHOUR Abdellah", "26,Rue larbi Touati,Akbou-Béjaia", "Béjaïa"],
  ["776", "CHERAGA", "AGA", "KADRI Safia", "Cité Administrative Somacob,BtC2, 1er étage,Bd Krim Belkacem-Béjaia", "Béjaïa"],
  ["797", "CHERAGA", "AGA", "BENFERRAH Meriem", "Cité 2068 Logements,Batiment 52,Bab Ezzouar-Alger", "Alger"],
  ["799", "CHERAGA", "AGA", "BOUSSAID Malika", "Cite Ahmed Faoussi,Reghaia-Alger", "Alger"],
  ["742", "CHERAGA", "AGA", "BOUHALI Mohamed", "Cooperative El Moustakbal Aissat Mustapha Reghaia-Alger", "Alger"],
  ["72702", "CHERAGA", "AGA", "BENAISSA Hamoud", "Cite 302 Logts,Hai El Badr Bt A21,N°16-Alger", "Alger"],
  ["72703", "CHERAGA", "AGA", "IDIR LAMIA", "600 Logements Cité Génie Sidar,Rue Salah Louanchi Bt N°04-Rez de Chaussée,Local N°05,TIZI OUZOU", "Tizi-Ouzou"],
  ["72704", "CHERAGA", "AGA", "TALEB SOUHILA", "TERMINIS 24,Ighil Ouazoug BEJAIA", "Béjaïa"],
  ["72706", "CHERAGA", "AGA", "HAMMOUM KHALED", "Cité les Palmiers Bt A Bloc A Aokas -BEJAIA", "Béjaïa"],
  ["72713", "CHERAGA", "AGA", "Mouhou Sofiane", "cité 69 logts LSP Bat B tazmalet bejaia", "Béjaïa"],
  ["72715", "CHERAGA", "AGA", "Oulmou Chahrazed", "Cité Oued ghire Bat54N 101-béjaia", "Béjaïa"],
  ["72717", "CHERAGA", "AGA", "CHAHED HAMZA", "Cité 416 Logts n° 16 E04-S14 - AADL EUCALYPTUS AKGER", "Alger"],
  ["72719", "CHERAGA", "AGA", "Mohamedi El Hadj", "Local N° 04, BT 31, Cité 570 Logts, Dar El Beida Alger", "Alger"],
  ["72720", "CHERAGA", "AGA", "MANSOURI DJAMILA", "Cité 60 logements, local N°01 RDC, Daïra et Commune de BOGHNI Wilaya de TIZI-OUZOU", "Tizi-Ouzou"],
  ["72721", "CHERAGA", "AGA", "SOUALAH MOHAND AMOKRANE", "65 logements sociaux participatifs (LSP), bâtiment 01, Akbou, wilaya de Bejaïa.", "Béjaïa"],
  ["72723", "CHERAGA", "AGA", "TALEB HAMZA", "lotissement Bouali N°01, Sidi Ahmed, BEJAIA", "Béjaïa"],
  ["301", "ANNABA", "AGD", "SALAH SALAH Yazid", "18 Rue attiya ahmed ANNABA", "Annaba"],
  ["302", "ANNABA", "AGD", "BOUALLEG SAMY", "12 Place Salah Eddine El Ayoubi ANNABA", "Annaba"],
  ["303", "ANNABA", "AGD", "BOURAOUI AMINE P/I", "Route du Sahara B,P,62 EL KALA W TAREF", "El-Tarf"],
  ["304", "ANNABA", "AGD", "OUDINA RIAD", "Cité les Frères Khaldi Béni Malek SKIKDA", "Skikda"],
  ["306", "ANNABA", "AGD", "LABIDI SAMIR", "Route Radai Amar code 04250 MESKIANA OUM EL BAOUAGHI", "Oum El Bouaghi"],
  ["307", "ANNABA", "AGD", "SAMAI Mohamed Wassim P/I", "2 Rue Hamid Benchaabane La Verdure BATNA", "Batna"],
  ["308", "ANNABA", "AGD", "SASSOUI RAOUF (P/I)", "BP 142 , Route Maaoufa, Code 05500 AIN TOUTA BATNA", "Batna"],
  ["309", "ANNABA", "AGD", "BOUHAFS MAHMOUD", "6 Avenue Emir Abdelkader BARIKA BATNA", "Barika"],
  ["310", "ANNABA", "AGD", "MECHRI MOULDI", "Bordj Larbi Boudiba BP 198 TEBESSA", "Tébessa"],
  ["311", "ANNABA", "AGD", "BENMANSSOUR WAHID", "Cité 100Logts, Route de Batna, KHENCHLA", "Khenchela"],
  ["312", "ANNABA", "AGD", "BOUKHIL KAMEL", "BD 1er Novembre 1954, BP 171 Ouenza TEBESSA", "Tébessa"],
  ["313", "ANNABA", "AGD", "AMAMRA DJAMEL", "ATARSIA BRAHIM SOUK AHRAS", "Souk-Ahras"],
  ["313-1", "ANNABA", "AGD", "AMAMRA DJAMEL", "Cité 1700 Logts, B 30, N°01 SOUK AHRAS", "Souk-Ahras"],
  ["313-2", "ANNABA", "AGD", "AMAMRA DJAMEL", "RUE ABDELHAMID BEN BADIS SEDARATA .SOUK AHRAS.", "Souk-Ahras"],
  ["314", "ANNABA", "AGD", "NADIR BENABBES", "Place Houari Boumédiene, 2ème étage, BP 277 Tougourt", "Touggourt"],
  ["315", "ANNABA", "AGD", "DAOUDI BADIS (P/I)", "1 Rue Med Nadir SKIKDA", "Skikda"],
  ["316", "ANNABA", "AGD", "ZEGHIDA AZZEDINE", "Cité 300 Logts, Mordj Dib Bt MD 01,AADL SKIKDA", "Skikda"],
  ["317", "ANNABA", "AGD", "BOUKAHLA HICHEM", "Cité 194 logts promotionnel Gerzg Travoski locaux N°168,169,170, Remdan Djamel-SKIKDA", "Skikda"],
  ["318", "ANNABA", "AGD", "BOUZERDE AHMED", "Cité 164 Logts Bachir Boukadoum El Harrouche SKIKDA", "Skikda"],
  ["319", "ANNABA", "AGD", "TEFAHI FAYCEL", "Rue du 1er Novembre 1954, Azzaba SKIKDA", "Skikda"],
  ["320", "ANNABA", "AGD", "MESSAI AHMED", "Cité du 17 Octobre , BP 18 EL OUED", "El-Oued"],
  ["321", "ANNABA", "AGD", "CHATER AMAR", "Rue Patrice Lumemba GUELMA", "Guelma"],
  ["322", "ANNABA", "AGD", "HEMAIRIA M'HAMED", "Rue Frikh Taif EL TAREF", "El-Tarf"],
  ["323", "ANNABA", "AGD", "MERZOUGUI SAMIR", "BD Seddik benyahia Plain Ouest ANNABA", "Annaba"],
  ["706", "ANNABA", "AGA", "GHENNAI MERIEM", "14,Cité Mohamed Namous - Skikda", "Skikda"],
  ["717", "ANNABA", "AGA", "YAHIAOUI Walid", "Résidence F.L.N BP N° 369, code 04200 Ain Beida - Oum El Bouaghi", "Oum El Bouaghi"],
  ["727", "ANNABA", "AGA", "ADJABI Rabah", "15, Rue SERIDI Mohamed Tahar - Guelma", "Guelma"],
  ["727-1", "ANNABA", "AGA", "ADJABI Rabah", "CITE 50 LOGEMENTS OUED ZENATI", "Guelma"],
  ["729", "ANNABA", "AGA", "Mme. BELAID Chahira Eps HARRAT", "Cité les Santos N°03 Entrée 01 Local N° 03- Annaba", "Annaba"],
  ["757", "ANNABA", "AGA", "M.HAMACHE Rachid", "Coopérative Menzel El Amel Cité 05 Juillet Bt N°05 Rez de Chaussée-Annaba", "Annaba"],
  ["773", "ANNABA", "AGA", "M.BELKHIRI Ahmed", "01,Rue Bouradi Ismail-BARIKA BATNA", "Batna"],
  ["788", "ANNABA", "AGA", "M. MESTOURI Abdelhak", "Coop Basma local N°3, Route de Bouhdid - Annaba", "Annaba"],
  ["73702", "ANNABA", "AGA", "BOUROUGA AMIRA", "Cité 900 logts local N°493, El-Bouni-ANNABA", "Annaba"],
  ["73703", "ANNABA", "AGA", "SEROUTA KHADIJA", "LES ALLEMAND ANNABA", "Annaba"],
  ["73704", "ANNABA", "AGA", "SAAIDIA RADIA", "Cité 502 Logts BT 05 ,N11 Commune et Daira El Hadjar wilaya ANNABA", "Annaba"],
  ["401", "ORAN", "AGD", "BALLI Reda Bouabdellah", "15 Avenue Hammou Mokhtar El Makkari,Ex Saint Eugène- Oran", "Oran"],
  ["402", "ORAN", "AGD", "BOUHADJARI KARIMA P/I", "N°04 citè 108 logts-Sidi Bel Abbes", "Sidi-Bel-Abbès"],
  ["403", "ORAN", "AGD", "BENOUDA BENOUMER", "18, Place du 1er Novembre 1954-Mostaganem", "Mostaganem"],
  ["404", "ORAN", "AGD", "CHERIF Abdelhamid", "Rèsidence El Mitak 01,bloc BC El Kiffan-Tlemcen", "Tlemcen"],
  ["405", "ORAN", "AGD", "KHELIFI Nadia", "CIA la Colline, Rue de La Palestine- Tiaret", "Tiaret"],
  ["406", "ORAN", "AGD", "ABDELMALEK Ilyes", "N°65, Four à chaux, rue N'Guyen Van Troy- Bèchar", "Béchar"],
  ["407", "ORAN", "AGD", "ZIANI Khaled", "N°08 Zaouia Bd Mouloud Feraoun-Saida", "Saida"],
  ["407-1", "ORAN", "AGD", "ZIANI Khaled", "Cité 30 Logt Errebahia", "Saida"],
  ["408", "ORAN", "AGD", "TEMMAM Khaled", "N°03 Centre Commercial \"AMRAD\"-Adrar", "Adrar"],
  ["408-1", "ORAN", "AGD", "TEMMAM Khaled Directeur / LAGHZAIEL Azzedine Responsable", "Cité TINKOFF - Tamanrasset", "Tamanrasset"],
  ["408-2", "ORAN", "AGD", "TEMMAM Khaled Directeur / OULHADJ Ahmed Responsable", "Place d'harmonie Timimoun", "Timimoun"],
  ["409", "ORAN", "AGD", "KHELLIL Hafida", "04,Rue Belhachemi Mouley-Oran", "Oran"],
  ["411", "ORAN", "AGD", "Adlane ZIZI MOUNIR", "N°18 Residence El Feth,20 Aout -Sidi Bel Abbes", "Sidi-Bel-Abbès"],
  ["412", "ORAN", "AGD", "BOURAHLI Houari", "24,Bd Emir Abdelkader,Arzew-Oran", "Oran"],
  ["413", "ORAN", "AGD", "MOKTEFI Mohamed Sofiane", "Citè Administrative Zhun Usto, ilot26- Oran", "Oran"],
  ["414", "ORAN", "AGD", "BOUCHLIHA Abed", "Bd Mohamed Khemisti-Relizane", "Relizane"],
  ["415", "ORAN", "AGD", "BAILICHE TAYEB", "Bd Mohamed Boudiaf-Ain Timouchent", "Aïn-Témouchent"],
  ["416", "ORAN", "AGD", "SARADJI Faycel", "Rue Mohamed Khemisti, BP 461, Maghnia-Tlemcen", "Tlemcen"],
  ["417", "ORAN", "AGD", "BELAFDAL Nasreddine", "Porte de Nedroma, Ghazaouet- Tlemcen", "Tlemcen"],
  ["417-1", "ORAN", "AGD", "BELAFDAL Nasreddine", "09 Rue de l'Indépendance Ilot N°36 Nedroma", "Tlemcen"],
  ["418", "ORAN", "AGD", "HAOUADJ Rabah", "Bd Zeffan Abed Ilot 67, Coopèrative 389-Tissemsilt", "Tissemsilt"],
  ["419", "ORAN", "AGD", "BESTANI Kheira", "Avenue de L'ALN, citè Bel-Air- Mascara", "Mascara"],
  ["786", "ORAN", "AGA", "BENAHMED Belabes", "22, Rue Résidence El fateh, Sidi Bel Abbes", "Sidi-Bel-Abbès"],
  ["792", "ORAN", "AGA", "SARIANE Abderrahman", "Résidence ARIBI, 116Logements, BlocA1 B, Akid LOTFI - Oran", "Oran"],
  ["752", "ORAN", "AGA", "BENRAHAL Djilali", "Oran Est Mililnium Cité Khemisti", "Oran"],
  ["74702", "ORAN", "AGA", "HARRATS KADDA", "N 19 B,18 Route Hassi Mamache ,section N 22,Groupe de propriété 49 Commune de Mazaghrane - MOSTAGANEM", "Mostaganem"],
  ["74705", "ORAN", "AGA", "YAHIAOUI Nesrine", "Boulevard Millinium,Bt C,Local n°13,Ilot C,Rez de chaussé Bir El Djir Oran", "Oran"],
  ["74707", "ORAN", "AGA", "AZRAR Abdelaziz", "Cité 05 Juillet 1962,Rue Bouchareb Ahmed Ain Essefra,Local n 04 Wilaya de Naama", "Naâma"],
  ["74708", "ORAN", "AGA", "BENCELLA BOUABDALLAH", "INTERSECTION RUE HADJERESSE ABDELKADER ET RUE MAAMER BELKOUDIA, OUED REHIOU, RELIZANE.", "Relizane"],
  ["502", "CONSTANTINE", "AGD", "TABBI ANNENI Med Zakaria", "Cité Boussouf BT7 Locaux N°157/158 Constantine", "Constantine"],
  ["503", "CONSTANTINE", "AGD", "BOUCETTA Med AMINE", "55 avenue Aouati Mostefa Constantine", "Constantine"],
  ["504", "CONSTANTINE", "AGD", "BOULARES Rima", "Cité Boutout Salah BP 24 MILA", "Mila"],
  ["505", "CONSTANTINE", "AGD", "ABDI Tarek", "1 Boulevard de L'ALN Hamma Bouziane", "Constantine"],
  ["506", "CONSTANTINE", "AGD", "KADOUR Samira", "Cité Financiere ,Bd Port Said SETIF", "Sétif"],
  ["507", "CONSTANTINE", "AGD", "ROULA Bachir", "Centre commercial Rue Larbi Benmhidi JIJEL", "Jijel"],
  ["508", "CONSTANTINE", "AGD", "CHAKER Mustapha", "Cité 44Logts BP 612 M'SILA", "M'Sila"],
  ["509", "CONSTANTINE", "AGD", "BOUAFIA Khaled", "Cité 1000Logts EL AMEL BP88 BISKRA", "Biskra"],
  ["510", "CONSTANTINE", "AGD", "DAOUD Mohamed", "Cité des 500 Logts BP470 Bordj Bouareridj", "Bordj-Bou-Arreridj"],
  ["511", "CONSTANTINE", "AGD", "HAMMAS Toufik", "Cité des 800 Logts Locaux N°33 et 06 EL EULMA - SETIF", "Sétif"],
  ["512", "CONSTANTINE", "AGD", "BESTANDJI Kawtar", "Arrondissement administratif DAKSI Constantine", "Constantine"],
  ["514", "CONSTANTINE", "AGD", "BOUKKEROU FOUAD", "Cité hihi EL MEKKI BP 344 OUM EL BOUAGHI", "Oum El Bouaghi"],
  ["514-1", "CONSTANTINE", "AGD", "BOUKKEROU FOUAD", "01 Cité 100 logts Ain Mlila", "Oum El Bouaghi"],
  ["515", "CONSTANTINE", "AGD", "BENHAMMADI Hamza", "Unité de voisinage 07 Ali Mendjli Constantine", "Constantine"],
  ["721", "CONSTANTINE", "AGA", "MAMACHE Abdelhamid", "Cité 564 Logements, Tour 39, N°1, Ain El Bey, Constantine", "Constantine"],
  ["724", "CONSTANTINE", "AGA", "MAHRANE Kheireddine", "5, Avenue Emir Abdelkader , Jijel", "Jijel"],
  ["759", "CONSTANTINE", "AGA", "BENAKCHA Louardi", "01,Rue ahmed Ben Abderezak, Arris 05200- BATNA", "Batna"],
  ["763", "CONSTANTINE", "AGA", "BEGHRICHE Chouaib", "12, Rue Izlioui Ali, El Khroub - Constantine", "Constantine"],
  ["784", "CONSTANTINE", "AGA", "MEKHZER HAKIM", "1 rue CHIHABI Bachir, Cité Emir Abdelkader , Constantine,", "Constantine"],
  ["793", "CONSTANTINE", "AGA", "ABDERZAG Chérif", "Cité du 1er Novembre 1954 Chelghoum Laid, Mila", "Mila"],
  ["794", "CONSTANTINE", "AGA", "BOUDJADI Soraya", "Cité BEN BOULAID Bt 10 Rez de chaussée N°07, Constantine", "Constantine"],
  ["795", "CONSTANTINE", "AGA", "BENSAYA Mouloud", "Cité Ain El Bey,290 logements, Bt 138, Nouvelle ville, Constantine", "Constantine"],
  ["767", "CONSTANTINE", "AGA", "BENDJAAFER Smail", "Lotissement 924, M’Sila", "M'Sila"],
  ["769", "CONSTANTINE", "AGA", "BOUKHELKHAL Abderrachid", "Chalet des pains N°160 commune et daira de constantine", "Constantine"],
  ["75704", "CONSTANTINE", "AGA", "BENOUELHA HAMZA", "Local 01, RUE SALEH MAZOUZ, commune RAS EL OUED, LOT 83, division 44, wilaya Bordj Bouarerridj", "Bordj-Bou-Arreridj"],
  ["75705", "CONSTANTINE", "AGA", "LEGRANI AZIEZ", "Rue Boulaakirba Zidane,Local N°03 EL MILIA", "Jijel"],
  ["601", "BOUZAREAH", "AGD", "ATTALAH MOHAMED RAFIK", "CITE EL DJAOUHARA RC, BT 03 LES HALLES, BELCOURT ALGER", "Alger"],
  ["602", "BOUZAREAH", "AGD", "ABOUDAOUD IKRAM", "74 RUE DIDOUCHE MOURAD ALGER", "Alger"],
  ["604", "BOUZAREAH", "AGD", "SOLTANI ABDENNOUR", "77, BOULVARD MOHAMED BOUDIAF - BLIDA", "Blida"],
  ["607", "BOUZAREAH", "AGD", "TERGOU KHIRRA (P/I)", "BOULEVARD DU NORD QUARTIER EST (EX CIA) N° 34 CHLEF", "Chlef"],
  ["609", "BOUZAREAH", "AGD", "ALIOUA REDHA KAMEL", "NIVEAU 104 LOCAL 1 A 03 RIADH EL FETH EL MADANIA ALGER", "Alger"],
  ["611", "BOUZAREAH", "AGD", "SEKSAF SONIA", "CENTRE COMMERCIAL DE BOUZAREAH", "Alger"],
  ["620", "BOUZAREAH", "AGD", "DJOUADI MOHAMED", "128 LOGEMENTS LSP ROUTE DE BOU ISMAIL KOLEA", "Tipaza"],
  ["621", "BOUZAREAH", "AGD", "BEDJ MUSTAPHA", "BLOC H CITE 600 LOGTS M'AKAM LAGHOUAT", "Laghouat"],
  ["622", "BOUZAREAH", "AGD", "MATSA HAKIM", "16 PLACE KENNEDY EL BIAR", "Alger"],
  ["625", "BOUZAREAH", "AGD", "SERRAF HAKIM", "CENTRE COMMERCIAL CARREFOUR , N° 25 CHERCHELL ,WILAYA DE TIPAZA", "Tipaza"],
  ["627", "BOUZAREAH", "AGD", "REZKALLAH REDHA", "14, RUE DJITLI MUSTAPHA, KHEMIS MILIANA - W- AIN DEFLLA", "Aïn-Defla"],
  ["629", "BOUZAREAH", "AGD", "SLIMANI ZOHEIR P/I", "160 LOGEMENTS LSP BLOC C 02 LOCAL N° 03/04 POLE URBAIN MEDEA", "Médéa"],
  ["629-1", "BOUZAREAH", "AGD", "SLIMANI ZOHEIR P/I", "TOUR D'AFFAIRES THENIET EL HADJER BP 719 MEDEA", "Médéa"],
  ["630", "BOUZAREAH", "AGD", "BENAMIROUCHE MOHAMED", "27, RUE DIDOUCHE MOURAD, ALGER", "Alger"],
  ["631", "BOUZAREAH", "AGD", "MESBAH ABD EL WAHEB", "CITE EL WIAM BT N°30, LOCAUX 01,02,03,04,05 - DJELFA", "Djelfa"],
  ["632", "BOUZAREAH", "AGD", "SEHOUANE NABILA", "RESIDENCE DES OLIVIERS, 1016 LOGTS BT D35, OUED ROMANE EL ACHOUR , ALGER", "Alger"],
  ["633", "BOUZAREAH", "AGD", "BIRI RIMA", "01, RUE DE LA REVOLUTION BENI MESSOUS-ALGER", "Alger"],
  ["634", "BOUZAREAH", "AGD", "NEDJAR MOURAD", "CITE 146 N°03 LOGTS LSP-TIPAZA", "Tipaza"],
  ["635", "BOUZAREAH", "AGD", "SLIMI RACHID", "CITE 873 LOGEMENTS AADL DAS CHAABANE BT N°04 LOCAUX 4,5,6,7 AIN BENIANE ALGER", "Alger"],
  ["636", "BOUZAREAH", "AGD", "KARA ALLAL SOFIANE", "Cité 2750 Logts AADL BT A7 -08 SIDI ABDELLAH, MAHALMA ZERALDA-Alger", "Alger"],
  ["713", "BOUZAREAH", "AGA", "ABRISSE Samia", "04,Place Ben Badis, Chéraga - Alger", "Alger"],
  ["755", "BOUZAREAH", "AGA", "TABI Mohamed El amine", "Cité 50 Logement Bt 07 N°01-Zeralda-Alger", "Alger"],
  ["760", "BOUZAREAH", "AGA", "BELAIDI MOUNIA", "Coopérative Elmostakbal Lots N°01, actuellement cité Mohammed Boudiaf N°03, Ouled Fayet, Alger.", "Alger"],
  ["770", "BOUZAREAH", "AGA", "FADEL EDDINE Houda", "Résidence Solem, Djenane Sfari, Commune de Bir Khadem, N°857, Section 02, Immeuble B3, Rez-de-chaussée.", "Alger"],
  ["76704", "BOUZAREAH", "AGA", "BENHALIMA Faycal", "N°14 c, rue freres larbi ben m'hidi,commune de Douira-Alger", "Alger"],
  ["76705", "BOUZAREAH", "AGA", "MEDAOUAR Fatma Zohra", "Lot polyclinique,coopérative 30,section 13-Bousmail-TIPASA", "Tipaza"],
  ["76706", "BOUZAREAH", "AGA", "BENAGOUNE HADDA", "cité 744 logements ilot 01 BT N°02 log 01 rez de chauseé-souidania-alger", "Alger"],
  ["76708", "BOUZAREAH", "AGA", "Mr SAKHAR HOCINE", "284, Abdi mouloud-kehraicia-ALGER", "Alger"],
  ["76709", "BOUZAREAH", "AGA", "Mr BENYZGER ABDELKADER", "300, Logts AADL sidi-lakhder AIN DEFLA", "Aïn-Defla"],
  ["76710", "BOUZAREAH", "AGA", "GACI SOUHILA EPSE YAHIAOUI", "CITE EL FAHS ROUTE MEFTAH, LOCAL N°03 LARBAA, BLIDA", "Blida"],
];

/** Réseau CAAR complet. */
export const RESEAU_CAAR: readonly ReseauAgence[] = RAW.map(([code, succ, type, directeur, adresse, wilaya]) => ({ code, succ, type, directeur, adresse, wilaya }));

/** Code d'agence comparable : « 206-1 », « 2061 » et 206.0 sont ramenés à la même clé. */
export const reseauKey = (code: unknown): string =>
  String(code ?? "")
    .trim()
    .replace(/\.0+$/, "")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase();

const BY_KEY = new Map(RESEAU_CAAR.map((agence) => [reseauKey(agence.code), agence] as const));

/** Agence du réseau pour un code lu dans un fichier (undefined si le code n'est pas dans le réseau). */
export function findAgence(code: unknown): ReseauAgence | undefined {
  return BY_KEY.get(reseauKey(code));
}

/** Agence ajoutée à la main au réseau (avec sa traçabilité). */
export interface ReseauAjout extends ReseauAgence {
  ajoutePar: string;
  ajouteLe: string;
  /** Fichier de production dans lequel le code a été rencontré. */
  fichier: string;
}

/** Recherche d'agence qui tient compte des agences ajoutées à la main (elles passent avant le réseau d'origine). */
export function makeFinder(ajouts: readonly ReseauAgence[]): (code: unknown) => ReseauAgence | undefined {
  const extra = new Map(ajouts.map((agence) => [reseauKey(agence.code), agence] as const));
  return (code) => {
    const hit = extra.get(reseauKey(code));
    if (hit) return hit.retire ? undefined : hit;
    return BY_KEY.get(reseauKey(code));
  };
}

/** Clé de succursale (« Cheraga », « Alger Bouzaréah »… → « BOUZAREAH »), null si elle n'est pas reconnue. */
export function reseauSucc(name: string): ReseauSucc | null {
  const text = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (/CHERAG/.test(text)) return "CHERAGA";
  if (/BOUZAR/.test(text)) return "BOUZAREAH";
  if (/ANNABA/.test(text)) return "ANNABA";
  if (/CONSTANTINE/.test(text)) return "CONSTANTINE";
  if (/ORAN/.test(text)) return "ORAN";
  return null;
}

/** Libellé affiché d'une succursale. */
export const RESEAU_LABELS: Readonly<Record<ReseauSucc, string>> = { CHERAGA: "Chéraga", BOUZAREAH: "Bouzaréah", ANNABA: "Annaba", CONSTANTINE: "Constantine", ORAN: "Oran" };
