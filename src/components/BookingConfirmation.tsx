import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import HomeIcon from './HomeIcon';

type Props = {
  title: string;
  subtitle?: string;
  date?: string;
  schedule?: string;
  referenceLabel: string;
  reference?: string;
  children: ReactNode;
  action: ReactNode;
};

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

export default function BookingConfirmation({ title, subtitle, date, schedule, referenceLabel, reference, children, action }: Props) {
  const timestamp = date ? Date.parse(date + 'T12:00:00Z') : NaN;
  return <View style={s.card}>
    <View style={s.row}>
      <View style={s.mark}><Text accessible={false} style={s.check}>✓</Text></View>
      <View style={s.copy}>
        <Text accessibilityRole="header" style={s.title}>{title}</Text>
        {!!subtitle && <Text style={s.meta}>{subtitle}</Text>}
      </View>
    </View>
    {!!date && <View style={[s.row, s.schedule]}>
      <HomeIcon name="calendar" size={21} color="#08788D"/>
      <View style={s.copy}>
        <Text style={s.value}>{Number.isFinite(timestamp) ? dateFormat.format(timestamp) : date}</Text>
        {!!schedule && <Text style={s.meta}>{schedule}</Text>}
      </View>
    </View>}
    {children}
    {!!reference && <View>
      <Text style={s.meta}>{referenceLabel}</Text>
      <Text selectable style={s.value}>{reference}</Text>
    </View>}
    {action}
  </View>;
}

const s = StyleSheet.create({
  card: {backgroundColor:'white', borderRadius:16, padding:14, gap:12, borderWidth:1, borderColor:'#E1E8EE'},
  row: {flexDirection:'row', alignItems:'center', gap:12},
  mark: {width:40, height:40, borderRadius:20, backgroundColor:'#DCF4E8', alignItems:'center', justifyContent:'center'},
  check: {color:'#157448', fontSize:22, fontWeight:'700'},
  copy: {flex:1, minWidth:0},
  title: {color:'#10273B', fontSize:20, fontWeight:'800'},
  meta: {color:'#526A80', fontSize:13, lineHeight:18},
  schedule: {padding:12, backgroundColor:'#EFF7F8', borderRadius:12},
  value: {color:'#273E51', fontSize:14, fontWeight:'600'},
});
