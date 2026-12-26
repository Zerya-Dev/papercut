import { test, type Context } from "mpt"

/** What a player is told about an item with this name, and the name that the client then knows. */
async function names({ player, step }: Context, texts: readonly string[]): Promise<Record<string, string>> {
  const seen: Record<string, string> = {}
  for (const text of texts) {
    const before = player.messageKeys().length
    await player.command(`item replace entity @s hotbar.0 with stick[custom_name=${text}]`, { mayBeUnknown: true })
    await step()
    seen[text] = `${player.messageKeys().slice(before).join(" | ")} -> ${player.inventory["hotbar.0"] ?? "nothing"}`
    await player.command("clear")
    await step()
  }
  return seen
}

const nested = (levels: number) => `${"{text:a,extra:[".repeat(levels)}b${"]}".repeat(levels)}`

const TEXTS: Record<string, string[]> = {
  "what it holds": [
    "a", '""', "{}", "[]", "[[]]", "[a]", "[a,b]", "[[a],[b,c]]", "[{text:a},b]", "[{text:a,extra:[b]},c]", "5", "1b", "true", "[1,2]", "[I;1,2]", "{text:5}", "{text:true}", "{text:{}}", "{text:[a]}", "{a:b}", "{color:red}",
    "{text:a}", "{text:a,b:c}", "{text:a,translate:b}", "{text:5,translate:b}", "{translate:b,score:{name:c,objective:d}}", "{type:text}", "{type:text,text:a}", "{type:text,translate:a}", "{type:nothing,text:a}", '{type:"minecraft:text",text:a}', "{type:5,text:a}",
    "{type:translatable,text:a,translate:b}",
  ],
  "translations": [
    "{translate:a}", "{translate:5}", "{translate:a,fallback:b}", "{translate:a,fallback:5}", "{translate:a,with:[]}", "{translate:a,with:[b,c]}", "{translate:a,with:b}", "{translate:a,with:[1,2]}", "{translate:a,with:[I;1,2]}", "{translate:a,with:[1b,2.5f,3d,4L,5s]}",
    "{translate:a,with:[true]}", "{translate:a,with:[{}]}", "{translate:a,with:[[]]}", "{translate:a,with:[b,{text:c}]}", "{translate:a,with:[b,1]}", "{type:translatable,with:[b]}",
  ],
  "keys, scores, selectors and data": [
    '{keybind:"key.jump"}', "{keybind:5}", "{score:{name:a,objective:b}}", "{score:{name:a}}", "{score:a}", '{score:{name:"*",objective:b}}', '{score:{name:"@s",objective:b}}', '{score:{name:"@x",objective:b}}', "{score:{name:5,objective:b}}",
    '{selector:"@a"}', '{selector:"@x"}', '{selector:"@a["}', '{selector:""}', "{selector:Alice}", '{selector:"@a",separator:b}', '{selector:"@a",separator:{}}', "{nbt:a}", '{nbt:a,storage:"b:c"}', '{nbt:a,storage:"B c"}', '{nbt:"",storage:b}',
    '{nbt:a,entity:"@s"}', '{nbt:a,entity:"@x"}', '{nbt:a,block:"1 2 3"}', '{nbt:a,block:"~ ~1 ~"}', '{nbt:a,block:"^ ^1 ^"}', "{nbt:a,block:b}", "{nbt:a,source:storage,storage:b}", "{nbt:a,source:entity,storage:b}", "{nbt:a,source:x,storage:b}",
    "{nbt:a,storage:b,interpret:true}", "{nbt:a,storage:b,plain:true}", "{nbt:a,storage:b,interpret:true,plain:true}", "{nbt:a,storage:b,separator:c}", "{nbt:a,storage:b,separator:{}}", '{nbt:a,storage:b,entity:"@s"}', "{type:nbt,nbt:a}",
  ],
  "pictures": [
    '{sprite:"block/stone"}', '{sprite:"Block"}', "{sprite:a,atlas:b}", '{sprite:a,atlas:"minecraft:blocks"}', '{sprite:a,atlas:"B b"}', "{atlas:b}", "{object:atlas,sprite:a}", "{object:atlas}", "{object:x,sprite:a}", "{object:player,player:Steve}",
    "{player:Steve}", "{player:{name:Steve}}", "{player:{}}", "{player:Steve,hat:false}", "{player:Steve,hat:true}", '{player:"a name that is too long"}', "{sprite:a,fallback:b}", "{sprite:a,fallback:{}}", "{type:object,sprite:a}", "{type:object}",
  ],
  "colors and letters": [
    "{text:a,color:red}", "{text:a,color:Red}", "{text:a,color:nothing}", "{text:a,color:reset}", '{text:a,color:"#12abEF"}', '{text:a,color:"#12"}', '{text:a,color:"#"}', '{text:a,color:"#1234567"}', '{text:a,color:"#00ff00"}', '{text:a,color:"#ff5555"}', '{text:a,color:"#-1"}', "{text:a,color:5}", '{text:a,color:""}',
    "{text:a,shadow_color:5}", "{text:a,shadow_color:5b}", "{text:a,shadow_color:[1.0,0.5,0.0,1.0]}", "{text:a,shadow_color:[1.0,0.5,0.0]}", "{text:a,shadow_color:red}", "{text:a,shadow_color:[2.0,0.5,0.0,-1.0]}", "{text:a,shadow_color:1.5f}",
    "{text:a,bold:true}", "{text:a,bold:false}", "{text:a,bold:1}", "{text:a,bold:5}", "{text:a,bold:0.5f}", "{text:a,bold:yes}", '{text:a,bold:"true"}', "{text:a,bold:[]}", "{text:a,italic:1b,underlined:1b,strikethrough:1b,obfuscated:1b}",
    "{text:a,font:b}", '{text:a,font:"B b"}', "{text:a,font:5}", "{text:a,font:{type:b}}", "{text:a,insertion:b}", "{text:a,insertion:5}",
  ],
  "clicks": [
    '{text:a,click_event:{action:open_url,url:"https://example.com"}}', '{text:a,click_event:{action:open_url,url:"ftp://example.com"}}', '{text:a,click_event:{action:open_url,url:"example.com"}}', '{text:a,click_event:{action:open_url,url:"https://a b"}}', '{text:a,click_event:{action:open_url,url:"HTTP://a"}}',
    '{text:a,click_event:{action:open_url,url:"https://"}}', '{text:a,click_event:{action:open_url,url:"https://a/%zz"}}', '{text:a,click_event:{action:open_url,url:"https://a/?b=[c]#d"}}', '{text:a,click_event:{action:open_url,url:"http:"}}', '{text:a,click_event:{action:open_url,url:"http:a"}}', '{text:a,click_event:{action:open_url,url:"https://a:b/"}}', "{text:a,click_event:{action:open_url}}",
    '{text:a,click_event:{action:open_file,path:"/a"}}', '{text:a,click_event:{action:run_command,command:"/a"}}', '{text:a,click_event:{action:run_command,command:""}}', "{text:a,click_event:{action:run_command,value:b}}", '{text:a,click_event:{action:run_command,command:"a\\nb"}}', '{text:a,click_event:{action:run_command,command:"a\\u00a7b"}}',
    "{text:a,click_event:{action:suggest_command,command:b}}", '{text:a,click_event:{action:suggest_command,command:"a\\nb"}}', "{text:a,click_event:{action:change_page,page:1}}", "{text:a,click_event:{action:change_page,page:0}}", '{text:a,click_event:{action:change_page,page:"1"}}', "{text:a,click_event:{action:copy_to_clipboard,value:b}}",
    "{text:a,click_event:{action:show_dialog,dialog:server_links}}", "{text:a,click_event:{action:show_dialog,dialog:nothing}}", "{text:a,click_event:{action:show_dialog,dialog:{}}}",
    "{text:a,click_event:{action:custom,id:b}}", "{text:a,click_event:{action:custom,id:b,payload:{c:1}}}", '{text:a,click_event:{action:custom,id:"B b"}}', "{text:a,click_event:{action:x}}", "{text:a,click_event:{}}", "{text:a,click_event:b}", "{text:a,clickEvent:{action:open_url,value:b}}",
  ],
  "what hovering shows": [
    "{text:a,hover_event:{action:show_text,value:b}}", "{text:a,hover_event:{action:show_text,value:{}}}", "{text:a,hover_event:{action:show_text}}", "{text:a,hover_event:{action:show_text,text:b}}", "{text:a,hover_event:{action:show_item,id:stone}}", "{text:a,hover_event:{action:show_item,id:stone,count:5}}", "{text:a,hover_event:{action:show_item,id:stone,count:0}}", "{text:a,hover_event:{action:show_item,id:stone,count:100}}",
    "{text:a,hover_event:{action:show_item,id:nothing}}", "{text:a,hover_event:{action:show_item,id:air}}", "{text:a,hover_event:{action:show_item}}", "{text:a,hover_event:{action:show_item,id:stone,components:{damage:3}}}", "{text:a,hover_event:{action:show_item,id:stone,components:{x:3}}}", "{text:a,hover_event:{action:show_item,id:stone,components:{custom_name:{}}}}",
    "{text:a,hover_event:{action:show_entity,id:cow,uuid:[I;1,2,3,4]}}", '{text:a,hover_event:{action:show_entity,id:cow,uuid:"00000001-0000-0002-0000-000300000004"}}', '{text:a,hover_event:{action:show_entity,id:cow,uuid:"1-2-3-4-5"}}', "{text:a,hover_event:{action:show_entity,id:cow,uuid:x}}", "{text:a,hover_event:{action:show_entity,id:cow,uuid:[1,2,3,4]}}",
    "{text:a,hover_event:{action:show_entity,id:cow,uuid:[I;1,2,3]}}", "{text:a,hover_event:{action:show_entity,id:cow}}", "{text:a,hover_event:{action:show_entity,id:nothing,uuid:[I;1,2,3,4]}}", "{text:a,hover_event:{action:show_entity,id:cow,uuid:[I;1,2,3,4],name:b}}", "{text:a,hover_event:{action:show_entity,id:cow,uuid:[I;1,2,3,4],name:{}}}",
    "{text:a,hover_event:{action:x}}", "{text:a,hover_event:{}}", "{text:a,hover_event:b}", "{text:a,hoverEvent:{action:show_text,value:b}}",
  ],
  "what follows": [
    "{text:a,extra:[]}", "{text:a,extra:[b]}", "{text:a,extra:b}", "{text:a,extra:[{}]}", "{text:a,extra:[[b,c]]}", "{text:a,extra:[1]}", "{text:a,extra:[b,{text:c,color:red}]}", '{text:a,extra:["",{text:b}]}', "{extra:[b]}", '["",{text:a},{text:b,bold:1b}]', "[{text:a,color:red}]", "[{text:a,color:red},{text:b}]",
    "{color:x}", "{text:5,color:x}", "{text:a,color:x,bold:y}", "{text:a,color:x,font:5,insertion:5}", "{text:a,color:x,extra:[]}", "[{text:a,color:x},b]", "[{text:a,color:x},{text:b,color:y}]", "[[{text:a,color:x}],5]", "[a,5]", "[5,a]", "{translate:a,with:[{text:b,color:x}]}", "{text:a,extra:[b,5]}",
  ],
}

for (const [group, texts] of Object.entries(TEXTS)) {
  test(`text: ${group}`, async (context) => context.check("names", await names(context, texts)))
}

test("text: how deep it may be", async (context) => {
  const seen: Record<string, string> = {}
  for (const levels of [50, 100, 200]) {
    const [answer] = Object.values(await names(context, [nested(levels)]))
    seen[levels] = `${answer?.slice(0, 60)}... ${answer?.length}`
  }
  context.check("names", seen)
})
