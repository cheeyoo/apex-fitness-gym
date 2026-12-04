import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Link,NavLink,useLocation} from 'react-router-dom';
import {Menu,X,UserRound,ShoppingCart,LogOut,ChevronDown} from 'lucide-react';
import {useCart} from '../context/useCart';
import {useAuth} from '../context/useAuth';
import emblem from '../assets/home/apex-emblem.png';
import './Navbar.css';

const links=[['Home','/'],['About Us','/about'],['Membership','/membership'],['Coaches','/coaches'],['Equipment','/equipment'],['Find Your Apex','/locations'],['Shop','/shop'],['Contact Us','/contact']];
const accountLinks=[['Dashboard','/dashboard'],['My Membership','/membership/my'],['View My Card','/membership/card'],['Attendance','/attendance'],['Orders','/orders']];

export default function Navbar(){
  const {cartCount}=useCart();
  const {user,logout}=useAuth();
  const location=useLocation();
  const [panels,setPanels]=useState({key:null,mobile:false,account:false});
  const [signingOut,setSigningOut]=useState(false);
  const [signOutError,setSignOutError]=useState('');
  const signingOutRef=useRef(false);
  const navRef=useRef(null);
  const headerRef=useRef(null);
  const accountRef=useRef(null);
  const mobileAccountRef=useRef(null);
  const mobileToggleRef=useRef(null);
  const accountToggleRef=useRef(null);
  const mobileAccountToggleRef=useRef(null);
  const menuOpen=panels.key===location.key&&panels.mobile;
  const accountOpen=Boolean(user)&&panels.key===location.key&&panels.account;
  const home=location.pathname==='/';
  const close=()=>setPanels({key:null,mobile:false,account:false});
  const closeAccount=()=>setPanels(current=>({...current,account:false}));
  const toggleAccount=()=>setPanels({key:location.key,mobile:menuOpen,account:!accountOpen});
  const signOut=async()=>{
    if(signingOutRef.current)return;
    signingOutRef.current=true;
    setSigningOut(true);
    setSignOutError('');
    try{await logout();close();}
    catch{setSignOutError('Sign out failed. Check your connection and try again.');}
    finally{signingOutRef.current=false;setSigningOut(false);}
  };

  // Keep one underline mounted so it can slide between the actual link positions.
  useLayoutEffect(()=>{
    const nav=navRef.current;
    let disposed=false;
    const update=()=>{
      if(disposed||!nav)return;
      const active=nav.querySelector('.is-active');
      nav.style.setProperty('--nav-indicator-opacity',active?'1':'0');
      if(active){
        nav.style.setProperty('--nav-indicator-x',`${active.offsetLeft-6}px`);
        nav.style.setProperty('--nav-indicator-width',`${active.offsetWidth+12}px`);
      }
    };
    update();
    const observer=new ResizeObserver(update);
    observer.observe(nav);
    nav.querySelectorAll('a').forEach(link=>observer.observe(link));
    document.fonts?.ready.then(update);
    return ()=>{disposed=true;observer.disconnect();};
  },[location.pathname]);

  useEffect(()=>{
    if(!menuOpen&&!accountOpen)return;
    const onPointerDown=(event)=>{
      if(!headerRef.current?.contains(event.target)){
        setPanels({key:null,mobile:false,account:false});
      }else if(accountOpen&&!accountRef.current?.contains(event.target)&&!mobileAccountRef.current?.contains(event.target)){
        setPanels(current=>({...current,account:false}));
      }
    };
    const onKeyDown=(event)=>{
      if(event.key!=='Escape')return;
      event.preventDefault();
      if(accountOpen){
        setPanels(current=>({...current,account:false}));
        const trigger=window.matchMedia('(max-width: 1200px)').matches?mobileAccountToggleRef.current:accountToggleRef.current;
        trigger?.focus();
      }else{
        setPanels({key:null,mobile:false,account:false});
        mobileToggleRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown',onPointerDown);
    document.addEventListener('keydown',onKeyDown);
    return ()=>{
      document.removeEventListener('pointerdown',onPointerDown);
      document.removeEventListener('keydown',onKeyDown);
    };
  },[menuOpen,accountOpen]);

  const accountItems=<>
    {user?.role==='admin'&&<NavLink to="/admin" onClick={close} className="apex-navbar__account-link">Staff workspace</NavLink>}
    {accountLinks.map(([label,to])=><NavLink to={to} key={to} onClick={close} className={({isActive})=>`apex-navbar__account-link ${isActive?'is-active':''}`}>{label}</NavLink>)}
    <button className="apex-navbar__signout" type="button" disabled={signingOut} onClick={signOut}><LogOut size={16}/>{signingOut?'Signing out…':'Sign Out'}</button>
    {signOutError&&<p role="alert" className="apex-navbar__signout-error">{signOutError}</p>}
  </>;
  const closeAccountOnBlur=(event)=>{
    if(event.relatedTarget&&!event.currentTarget.contains(event.relatedTarget))closeAccount();
  };

  return <header ref={headerRef} className={`apex-navbar ${home?'apex-navbar--home':''}`}>
    <div className="apex-navbar__inner">
      <Link className="apex-navbar__brand" to="/" onClick={close} aria-label="Apex Fitness Gym Home"><img src={emblem} alt="" className="apex-navbar__emblem"/><span><b>APEX</b> FITNESS GYM</span></Link>
      <nav ref={navRef} className="apex-navbar__links" aria-label="Main navigation">
        {links.map(([label,to])=><NavLink to={to} key={to} end={to==='/'} onClick={close} className={({isActive})=>`apex-navbar__link ${isActive?'is-active':''}`}>{label}</NavLink>)}
        <span className="apex-navbar__indicator" aria-hidden="true"/>
      </nav>
      <div className="apex-navbar__actions">
        <Link className="apex-navbar__cart" to="/cart" onClick={close} aria-label={`Shopping cart with ${cartCount} items`}><ShoppingCart size={20}/><span>{cartCount}</span></Link>
        {user?<div className="apex-navbar__account-wrap" ref={accountRef} onBlur={closeAccountOnBlur}>
          <button ref={accountToggleRef} className="apex-navbar__account" type="button" aria-expanded={accountOpen} aria-controls="apex-account-navigation" onClick={toggleAccount}><UserRound size={20}/><span>My Account</span></button>
          <nav id="apex-account-navigation" className={`apex-navbar__account-menu ${accountOpen?'is-open':''}`} aria-label="Account navigation" aria-hidden={!accountOpen} inert={!accountOpen}>{accountItems}</nav>
        </div>:<Link className="apex-navbar__account" to="/login" onClick={close}><UserRound size={20}/><span>Account</span></Link>}
        <button ref={mobileToggleRef} className="apex-navbar__toggle" type="button" aria-label={menuOpen?'Close navigation':'Open navigation'} aria-expanded={menuOpen} aria-controls="apex-mobile-navigation" onClick={()=>setPanels({key:location.key,mobile:!menuOpen,account:false})}>{menuOpen?<X size={24}/>:<Menu size={24}/>}</button>
      </div>
    </div>
    <div className={`apex-navbar__mobile-panel ${menuOpen?'is-open':''}`} aria-hidden={!menuOpen} inert={!menuOpen}>
      <div className="apex-navbar__mobile-clip">
        <nav id="apex-mobile-navigation" className="apex-navbar__mobile" aria-label="Mobile navigation">
          {links.map(([label,to])=><NavLink to={to} key={to} onClick={close} end={to==='/'} className={({isActive})=>`apex-navbar__link ${isActive?'is-active':''}`}>{label}</NavLink>)}
          {user?<div className="apex-navbar__mobile-account-wrap" ref={mobileAccountRef} onBlur={closeAccountOnBlur}>
            <button ref={mobileAccountToggleRef} className="apex-navbar__mobile-account" type="button" aria-expanded={accountOpen} aria-controls="apex-mobile-account-navigation" onClick={toggleAccount}><UserRound size={18}/>My Account<ChevronDown size={16} className={accountOpen?'is-expanded':''}/></button>
            <div className={`apex-navbar__mobile-account-panel ${accountOpen?'is-open':''}`} aria-hidden={!accountOpen} inert={!accountOpen}>
              <div className="apex-navbar__mobile-clip"><nav id="apex-mobile-account-navigation" className="apex-navbar__mobile-account-links" aria-label="Mobile account navigation">{accountItems}</nav></div>
            </div>
          </div>:<Link className="apex-navbar__mobile-account" to="/login" onClick={close}><UserRound size={18}/>Sign In</Link>}
        </nav>
      </div>
    </div>
  </header>;
}
