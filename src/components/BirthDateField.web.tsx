export default function BirthDateField({value,latest,earliest,label='Date of birth',onSelect}:{value:string;latest:string;earliest?:string;label?:string;onSelect:(date:string)=>void}){
  return <label style={{display:'grid',gap:6,color:'#4D6375',fontSize:13}}>{label}
    <input type="date" value={value} min={earliest} max={latest} onChange={e=>onSelect(e.target.value)} style={{minHeight:46,border:'1px solid #D6E1E9',borderRadius:12,padding:'0 12px',fontSize:15}}/>
  </label>;
}
