"""Card versions and the edition assignments for battle forms."""

VERS = [
  ('red','红',1,1996,'kanto','red-blue','#e3350d'),
  ('green','绿',1,1996,'kanto','red-blue','#3fa129'),
  ('blue','蓝',1,1996,'kanto','red-blue','#2f6eb5'),
  ('yellow','皮卡丘',1,1998,'kanto','yellow','#f2c53d'),
  ('gold','金',2,1999,'original-johto','gold','#d4a72c'),
  ('silver','银',2,1999,'original-johto','silver','#9fb2c0'),
  ('crystal','水晶',2,2000,'original-johto','crystal','#74c7d6'),
  ('ruby','红宝石',3,2002,'hoenn','ruby-sapphire','#b02a3a'),
  ('sapphire','蓝宝石',3,2002,'hoenn','ruby-sapphire','#2b5fa8'),
  ('emerald','绿宝石',3,2004,'hoenn','emerald','#2f8f6b'),
  ('firered','火红',3,2004,'kanto','firered-leafgreen','#e04a1e'),
  ('leafgreen','叶绿',3,2004,'kanto','firered-leafgreen','#4c9a2a'),
  ('diamond','钻石',4,2006,'original-sinnoh','diamond-pearl','#7a9ec9'),
  ('pearl','珍珠',4,2006,'original-sinnoh','diamond-pearl','#d98ab5'),
  ('platinum','白金',4,2008,'extended-sinnoh','platinum','#b9b4a8'),
  ('heartgold','心金',4,2009,'updated-johto','heartgold-soulsilver','#d8a13a'),
  ('soulsilver','魂银',4,2009,'updated-johto','heartgold-soulsilver','#a9b6c6'),
  ('black','黑',5,2010,'original-unova','black-white','#3a3a46'),
  ('white','白',5,2010,'original-unova','black-white','#e8e6df'),
  ('black2','黑2',5,2012,'updated-unova','black-white','#4a4458'),
  ('white2','白2',5,2012,'updated-unova','black-white','#d9d2c4'),
  ('x','X',6,2013,'kalos','x-y','#2f6fbe'),
  ('y','Y',6,2013,'kalos','x-y','#d8354f'),
  ('or','欧米加红宝石',6,2014,'updated-hoenn','oras','#c0392b'),
  ('as','阿尔法蓝宝石',6,2014,'updated-hoenn','oras','#2f6fa8'),
  ('sun','太阳',7,2016,'original-alola','home','#f08a24'),
  ('moon','月亮',7,2016,'original-alola','home','#5a4b9c'),
  ('us','究极太阳',7,2017,'updated-alola','home','#e0762b'),
  ('um','究极月亮',7,2017,'updated-alola','home','#6a52b8'),
  ('sword','剑',8,2019,'galar','home','#2f7fb5'),
  ('shield','盾',8,2019,'galar','home','#b03a3a'),
  ('bd','晶灿钻石',8,2021,'original-sinnoh','home','#8fb2d8'),
  ('sp','明亮珍珠',8,2021,'original-sinnoh','home','#e3a2c4'),
  ('pla','传说 阿尔宙斯',8,2022,'hisui','home','#8a7a5c'),
  ('scarlet','朱',9,2022,'paldea','home','#c0392b'),
  ('violet','紫',9,2022,'paldea','home','#7b4fa8'),
]

SHAPE_GROUPS = {
    'xy': (6, ('x', 'y')),
    'oras': (6, ('or', 'as')),
    'usum': (7, ('us', 'um')),
    'swsh': (8, ('sword', 'shield')),
    'za': (9, ('za',)),
}

DIAMOND_VERSIONS = {
    'mega': ('x', 'y', 'or', 'as'),
    'gmax': ('sword', 'shield'),
    'ultra': ('us', 'um'),
}


def special_version_overrides(stat_history):
    return {
        form: SHAPE_GROUPS[group]
        for group, forms in stat_history['specialVersionGroups'].items()
        for form in forms
    }


def assigned_form_version(form, supported):
    index = 2166136261
    for ch in str(form['id']):
        index = ((index ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return supported[index % len(supported)]
