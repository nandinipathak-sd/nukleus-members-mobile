import {useState} from 'react';
import {Platform,Pressable,StyleSheet,Text,View} from 'react-native';
import DateTimePicker, {DateTimePickerAndroid} from '@react-native-community/datetimepicker';
import HomeIcon from './HomeIcon';

type Props={value:string;latest:string;earliest?:string;label?:string;onSelect:(date:string)=>void};
export default function BirthDateField({value,latest,earliest,label='Date of birth',onSelect}:Props){
  const [open,setOpen]=useState(false);
  const selected=new Date((value || latest)+'T12:00:00');
  const display=value?selected.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'}):'Choose '+label.toLowerCase();
  const minimumDate=earliest?new Date(earliest+'T00:00:00'):undefined;
  function save(date:Date) {
    const day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
    onSelect(day);
    setOpen(false);
  }
  function openCalendar() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({value:selected,mode:'date',display:'calendar',
        minimumDate,maximumDate:new Date(latest+'T23:59:59'),onValueChange:(_,date)=>save(date)});
      return;
    }
    setOpen(!open);
  }
  return <View style={s.field}><Text style={s.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label+', '+display} accessibilityState={{expanded:open}} style={s.button} onPress={openCalendar}>
      <Text style={s.value}>{display}</Text><HomeIcon name="calendar" size={19} color="#526A80"/>
    </Pressable>
    {open && <DateTimePicker value={selected} mode="date" display="inline" minimumDate={minimumDate} maximumDate={new Date(latest+'T23:59:59')}
      onDismiss={()=>setOpen(false)} onValueChange={(_,date)=>save(date)}/>}
  </View>;
}
const s=StyleSheet.create({field:{gap:6},label:{fontSize:13,fontWeight:'600',color:'#4D6375'},button:{backgroundColor:'white',borderColor:'#D6E1E9',borderWidth:1,borderRadius:12,minHeight:46,paddingHorizontal:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},value:{fontSize:15,color:'#13273C'}});
