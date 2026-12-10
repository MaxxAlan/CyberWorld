import {localSave,writeCheckpoint} from './rules.mjs';
import {acquireAdventureWriter} from './world-knowledge.mjs';
const dict={
 en:null,
 vi:['Chương mở đầu','Bản đồ thế giới','Ngôn ngữ','KHU VỰC ĐẦU TIÊN · CHƯƠNG CHƠI THỬ MIỄN PHÍ','Bên kia','Cổng Trắng.','Thức tỉnh dưới chân núi. Đọc đòn của quái thú. Quyết định mang theo gì khi qua cổng.','Chơi','Xem chương mở đầu ↓','Chơi ngay trên trình duyệt · Không tài khoản · Không thu tiền','TRANH Ý TƯỞNG · KHÔNG PHẢI CẢNH CHƠI','Đường qua cổng.','Chín nhịp nhiệm vụ, một nghề Chiến Binh. Luyện đánh, rồi tự chọn cách bước qua cổng.','Thức tỉnh','Chọn cửa Chiến Binh, né đòn của quái và lấy vũ khí.','Đối mặt Rốn Thủ','Đọc tín hiệu, né đòn quét và đánh vào lõi khi lộ.','Bước qua cổng','Nghe Giáo Quan. Nhận đúng một phần thưởng hoặc bỏ qua; cổng vẫn mở.','Bản thử nghiệm độc lập trên trình duyệt. Game Unreal đang phát triển.'],
 'zh-CN':['章节','世界图鉴','语言','首个区域 · 免费网页章节','穿越','白门。','在山脚苏醒，观察怪物冲锋，在穿越白门前做出选择。','开始','查看章节 ↓','浏览器直接游玩 · 无需账号 · 无需付费','世界概念图 · 非实机画面','通往彼岸。','九个任务节点，可体验战士。掌握战斗节奏，再选择如何通过白门。','觉醒','选择战士之门，躲避怪物并获得武器。','挑战 Rốn Thủ','察觉预警、躲避横扫，在核心暴露时进攻。','穿过大门','听取教官提议。选择一项奖励或直接离开。','独立网页原型。Unreal 本体仍在开发中。'],
 ja:['チャプター','世界図鑑','言語','最初の地域 · 無料ウェブ章','白の門の','その先に。','山の麓で目覚め、獣の突進を読み、何を手に門を越えるか決めよう。','プレイ','章を見る ↓','ブラウザーで遊ぶ · 登録不要 · 無料','世界観イラスト · 実機画面ではありません','門への道。','9つのミッションと戦士。戦いのリズムをつかみ、自分の選択で門を越えよう。','目覚め','戦士の扉を選び、怪物を避けて武器を得る。','Rốn Thủ に挑む','予兆を読み、回避し、むき出しのコアを攻撃する。','門を通る','教官から報酬を一つ選ぶか、そのまま進む。','独立したブラウザー試作版。Unreal 版は開発中です。'],
 ko:['챕터','세계 도감','언어','첫 지역 · 무료 웹 챕터','백색 관문','너머로.','산 아래에서 깨어나 야수의 돌진을 읽고, 관문 너머로 무엇을 가져갈지 결정하세요.','시작','챕터 보기 ↓','브라우저에서 바로 플레이 · 계정 불필요 · 무료','세계관 콘셉트 이미지 · 게임 화면 아님','관문으로 가는 길.','아홉 단계의 임무와 전사 직업. 전투의 리듬을 익히고 관문을 지나세요.','각성','전사의 문을 선택하고 괴물을 피한 뒤 무기를 찾으세요.','Rốn Thủ와 대결','공격을 예측하고 피한 뒤 드러난 핵을 공격하세요.','관문 통과','교관의 보상을 하나 받거나 그대로 지나가도 됩니다.','독립 브라우저 프로토타입입니다. Unreal 버전은 개발 중입니다.']
};
const keys=['chapter','atlas','language','kicker','title1','title2','lead','play','preview','note','art','arc','arcLead','rise','riseBody','face','faceBody','cross','crossBody','footer'];
const nodes=[...document.querySelectorAll('[data-copy]')].map(el=>[el,el.textContent,keys.indexOf(el.dataset.copy)]);
const lang=document.querySelector('#languageSelect');
const newRun=document.querySelector('#newRun');
const restartText={en:['New run','Start over and replace the saved checkpoint?'],vi:['Chơi lại từ đầu','Bắt đầu lại và xóa mốc đã lưu?'],'zh-CN':['重新开始','从头开始并替换已保存的检查点？'],ja:['最初から','保存したチェックポイントを削除してやり直しますか？'],ko:['새로 시작','저장된 체크포인트를 지우고 다시 시작할까요?']};
const resumeText={
 en:['Continue','View completion','Checkpoint','Saved on this browser'],
 vi:['Chơi tiếp','Xem kết quả','Mốc nhiệm vụ','Đã lưu trên trình duyệt này'],
 'zh-CN':['继续','查看结果','检查点','保存在此浏览器中'],
 ja:['続ける','結果を見る','チェックポイント','このブラウザーに保存'],
 ko:['이어하기','결과 보기','체크포인트','이 브라우저에 저장됨']
};
function apply(code){
 if(!Object.hasOwn(dict,code))code='en';
 document.documentElement.lang=code;lang.value=code;
 for(const [el,fallback,i] of nodes)el.textContent=dict[code]?.[i]??fallback;
 const s=localSave(),labels=resumeText[code],status=document.querySelector('#saveNote');
 const has=!!s?.step;
 if(has)for(const el of document.querySelectorAll('[data-copy="play"]'))el.textContent=labels[s.complete?1:0];
 status.textContent=has?labels[2]+' '+String(s.step+1).padStart(2,'0')+' / 09 · '+labels[3]:'';
 status.hidden=!has;newRun.hidden=!has;newRun.textContent=restartText[code][0];
}
try{apply(localStorage.getItem('cyberworld.locale')||'en');}catch{apply('en');}
lang.addEventListener('change',()=>{apply(lang.value);try{localStorage.setItem('cyberworld.locale',lang.value);}catch{}});

newRun.onclick=async()=>{
 if(!window.confirm((restartText[lang.value]??restartText.en)[1]))return;
 newRun.disabled=true;
 const writer=await acquireAdventureWriter(navigator.locks);
 try{
  if(!writer.canWrite())throw Error('Save lock unavailable');
  writeCheckpoint(localStorage,null);
 }catch{window.alert(lang.value==='vi'?'Không thể xóa checkpoint. Hãy đóng tab game khác hoặc dùng trình duyệt hỗ trợ khóa.':'Could not clear the checkpoint. Close other game tabs or use a browser with safe locking.');return;}
 finally{writer.release();newRun.disabled=false;}
 window.location.assign('./play.html');
};
window.addEventListener('pageshow',()=>apply(lang.value));
window.addEventListener('storage',()=>apply(lang.value));
